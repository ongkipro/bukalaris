import { ApprovalStep } from "@/components/approval-step";
import { Facts } from "@/components/console-section";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { periode } from "@/lib/billing";
import type { CompState } from "@bukalaris/db";
import { requestStoreCompAction, runStoreCompAction } from "./actions";

/**
 * C18: a free period of one store, on its own page (`from="store"`, the form in a panel) and in the billing page's panel, where the store was just chosen
 * by name. The period is the server's and an approved request is found by the store, so no number is typed.
 */
export function FreePeriod({ from, storeId, storeName, comp: { next, request } }: { from: "store" | "billing"; storeId: number; storeName: string; comp: CompState }) {
  const facts = <Facts items={[["Toko", storeName], ["Periode berikutnya", periode(next)], ["Nilai", "Rp 0"]]} />;
  const reason = <div className="grid gap-1.5"><Label htmlFor="ask-reason">Alasan masa gratis</Label><Input id="ask-reason" name="reason" required minLength={5} maxLength={500} /></div>;
  const ask = requestStoreCompAction.bind(null, from, storeId, next.periodIndex);
  return (
    <div className="grid justify-items-start gap-3" data-testid="store-comp">
      <ApprovalStep
        request={request}
        again={request?.periodIndex !== next.periodIndex}
        facts={request ? [["Masa gratis", periode(request)], ["Nilai", "Rp 0"], ["Alasan", request.reason]] : []}
        run={runStoreCompAction.bind(null, from, storeId)}
        runLabel="Jalankan masa gratis"
        confirm={{ title: "Jalankan masa gratis?", message: `${storeName}${request ? `, ${periode(request)}` : ""}, Rp 0. Tidak bisa dibatalkan. Tagihan periode itu yang belum dibayar ikut dibatalkan.` }}
        ask={from === "billing" ? (
          <form action={ask} className="grid w-full gap-5" aria-label="Ajukan masa gratis">
            <CsrfField />
            {facts}
            {reason}
            <div><SubmitButton>Ajukan masa gratis</SubmitButton></div>
          </form>
        ) : (
          <SidePanel name="gratis" title="Beri masa gratis" description="Bukan pendapatan. Butuh persetujuan orang kedua." triggerVariant="outline" triggerSize="sm" trigger="Beri masa gratis">
            <form action={ask} className={panelFormClass} aria-label="Ajukan masa gratis">
              <PanelBody>
                <CsrfField />
                {facts}
                {reason}
              </PanelBody>
              <PanelFooter><SubmitButton>Ajukan masa gratis</SubmitButton></PanelFooter>
            </form>
          </SidePanel>
        )}
      />
    </div>
  );
}
