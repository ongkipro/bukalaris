import { ConsoleSection } from "@/components/console-section";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { templateLabel } from "@/lib/status";
import { CUSTOM_TEMPLATES, type CustomTemplate, type Template } from "@bukalaris/db";
import { AccountStep } from "../../accounts/account-action";
import { setCustomThemeAction } from "../actions";

/** D-120: the theme Bukalaris made for this store. No other store sees it. */
export function CustomTheme({ store, canManage }: { store: { id: number; template: Template; customTemplate: CustomTemplate | null }; canManage: boolean }) {
  const custom = store.customTemplate;
  return (
    <ConsoleSection
      id="tema-custom"
      title="Tema custom"
      data-testid="custom-theme"
      action={canManage && (
        <AccountStep name="tema-custom" title="Tema custom toko" note="Hanya toko ini yang melihatnya. Penjual memakainya dari menu Tema." trigger="Ubah" action={setCustomThemeAction.bind(null, store.id, custom)} submit={<SubmitButton pendingText="Menyimpan…">Simpan</SubmitButton>}>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="custom-template">Tema</Label>
            <NativeSelect id="custom-template" name="template" defaultValue={custom ?? ""} aria-describedby="custom-template-help">
              <option value="">Tanpa tema custom</option>
              {CUSTOM_TEMPLATES.map((t) => <option key={t} value={t}>{templateLabel[t]}</option>)}
            </NativeSelect>
            <p id="custom-template-help" className="text-xs text-muted-foreground">Kalau tema yang sedang dipakai dicabut atau diganti, toko langsung kembali ke Etalase. Isi dan pengaturannya tetap tersimpan.</p>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="custom-reason">Alasan</Label>
            <Input id="custom-reason" name="reason" required minLength={5} maxLength={200} />
          </div>
        </AccountStep>
      )}
    >
      <p className="text-sm">{custom ? <><span className="font-medium">{templateLabel[custom]}</span>{store.template === custom ? ", sedang dipakai." : `, belum dipakai. Toko memakai ${templateLabel[store.template]}.`}</> : <span className="text-muted-foreground">Tidak ada. Toko memakai {templateLabel[store.template]}.</span>}</p>
    </ConsoleSection>
  );
}
