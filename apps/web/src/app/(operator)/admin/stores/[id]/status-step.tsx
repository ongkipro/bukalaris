import { AccountStep } from "../../accounts/account-action";
import { ConsoleSection } from "@/components/console-section";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { REASON_CODES } from "@/lib/governance";
import { setStoreStatusDetailAction } from "../actions";

/** Suspend or reactivate (C-06): one line on the page; what it does, the store's name, the reason and the case stand in its panel. `cases`: undefined when this operator may not read cases. */
export function StoreStatusStep({ store, cases }: { store: { id: number; name: string; slug: string; status: "active" | "suspended" }; cases: readonly { caseNumber: string | null; title: string; status: string }[] | undefined }) {
  const suspend = store.status === "active";
  const open = cases?.filter((c) => c.caseNumber && c.status !== "resolved" && c.status !== "closed");
  const label = suspend ? "Tangguhkan toko" : "Aktifkan kembali";
  return (
    <ConsoleSection
      id="status-toko"
      danger={suspend}
      title={suspend ? "Tangguhkan toko" : "Aktifkan kembali toko"}
      description={suspend ? "Seller Admin dan toko online tertutup sampai diaktifkan lagi." : "Toko terbuka lagi. Utang yang tercatat tidak berubah."}
      action={
        <AccountStep
          name={suspend ? "tangguhkan" : "aktifkan"}
          title={`${label}${suspend ? "" : " toko"}?`}
          note={suspend ? `Seller Admin dan toko online /${store.slug} tertutup sampai diaktifkan lagi. Tagihan langganan baru berhenti selama itu. Utang tidak terhapus, dan membayar tidak mencabut penangguhan.` : `Seller Admin dan toko online /${store.slug} terbuka lagi. Utang tidak berubah.`}
          trigger={label}
          action={setStoreStatusDetailAction.bind(null, store.id, suspend ? "suspended" : "active")}
          submit={<SubmitButton variant={suspend ? "destructive" : "default"} pendingText={suspend ? "Menangguhkan…" : "Mengaktifkan…"}>{label}</SubmitButton>}
        >
          {suspend && (
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="storeName">Ketik nama toko</Label>
              <Input id="storeName" name="storeName" required autoComplete="off" aria-describedby="storeName-help" />
              <p id="storeName-help" className="text-xs text-muted-foreground">Persis: <strong className="text-foreground">{store.name}</strong></p>
            </div>
          )}
          <div className="grid content-start gap-1.5">
            <Label htmlFor="reasonCode">Kode alasan</Label>
            <NativeSelect id="reasonCode" name="reasonCode" defaultValue="operator_decision">{REASON_CODES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</NativeSelect>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="caseId">Kasus (opsional)</Label>
            {open ? (
              <NativeSelect id="caseId" name="caseId" disabled={open.length === 0}>
                <option value="">{open.length ? "Tanpa kasus" : "Belum ada kasus terbuka"}</option>
                {open.map((c) => <option key={c.caseNumber} value={c.caseNumber!}>{c.caseNumber} · {c.title}</option>)}
              </NativeSelect>
            ) : (
              <Input id="caseId" name="caseId" placeholder="C-000123" pattern="C-\d{6,}" />
            )}
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="reason">Alasan {suspend ? "penangguhan" : "pengaktifan kembali"}</Label>
            <Input id="reason" name="reason" required minLength={5} maxLength={500} aria-describedby="reason-help" />
            <p id="reason-help" className="text-xs text-muted-foreground">{suspend ? "Hanya untuk tim, tercatat di audit atas namamu." : "Tercatat di audit atas namamu."}</p>
          </div>
          {suspend && (
            <div className="grid gap-1.5 sm:col-span-2">
              <Label htmlFor="ownerMessage">Pesan untuk pemilik (dikirim lewat email)</Label>
              <Textarea id="ownerMessage" name="ownerMessage" required minLength={5} maxLength={500} rows={3} />
            </div>
          )}
        </AccountStep>
      }
    />
  );
}
