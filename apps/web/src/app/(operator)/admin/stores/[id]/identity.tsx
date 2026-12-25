import { ConsoleSection, Facts } from "@/components/console-section";
import { CopyButton } from "@/components/copy-button";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { inlineLinkClass } from "@/lib/ui";
import { AccountStep } from "../../accounts/account-action";
import { updateStoreIdentityAction } from "../actions";

const None = () => <span className="text-muted-foreground">Belum diisi penjual</span>;

/** Name, address and the contact the seller publishes on its storefront (public there, so shown in full), with the correction of name and address (T-199). */
export function StoreIdentity({ store, orders, canManage }: { store: { id: number; name: string; slug: string; whatsapp: string | null; publicEmail: string | null }; orders: number; canManage: boolean }) {
  const { name, slug, whatsapp, publicEmail } = store;
  return (
    <ConsoleSection
      id="identitas"
      title="Identitas dan kontak publik"
      data-testid="store-identity"
      action={canManage && (
        <AccountStep name="identitas" title="Ubah nama atau alamat toko" trigger="Ubah" action={updateStoreIdentityAction.bind(null, store.id, { name, slug })} submit={<SubmitButton pendingText="Menyimpan…">Simpan</SubmitButton>}>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="identity-name">Nama toko</Label>
            <Input id="identity-name" name="name" defaultValue={name} required maxLength={200} autoComplete="off" />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="identity-slug">Alamat toko</Label>
            <Input id="identity-slug" name="slug" defaultValue={slug} required maxLength={63} disabled={orders > 0} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="identity-slug-help" />
            <p id="identity-slug-help" className="text-xs text-muted-foreground">
              {orders > 0 ? "Toko ini sudah punya pesanan, jadi alamatnya tetap." : "Alamat lama langsung mati dan bisa dipakai toko lain. Tautan yang sudah dibagikan tidak dialihkan."}
            </p>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="identity-reason">Alasan</Label>
            <Input id="identity-reason" name="reason" required minLength={5} maxLength={200} aria-describedby="identity-reason-help" />
            <p id="identity-reason-help" className="text-xs text-muted-foreground">Tercatat di audit atas namamu.</p>
          </div>
        </AccountStep>
      )}
    >
      <Facts
        items={[
          ["Nama", name],
          ["Alamat", <span key="slug" className="font-mono">{slug}</span>],
          ["WhatsApp", whatsapp ? <span key="wa" className="flex flex-wrap items-center gap-x-2"><a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" className={inlineLinkClass}>+{whatsapp}</a><CopyButton value={`+${whatsapp}`} label="nomor WhatsApp toko" /></span> : <None key="wa" />],
          ["Email", publicEmail ? <a key="mail" href={`mailto:${publicEmail}`} className={inlineLinkClass}>{publicEmail}</a> : <None key="mail" />],
        ]}
      />
    </ConsoleSection>
  );
}
