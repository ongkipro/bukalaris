import { ConsoleSection } from "@/components/console-section";
import { KeepForm } from "@/components/keep-form";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { consoleGate } from "@/lib/console-gate";
import { Checkbox } from "@/components/ui/checkbox";
import { checkRowClass } from "@/lib/ui";
import { VipFields } from "../store-vip";
import { AccessDenied } from "../../access-denied";
import { createStoreAction } from "../actions";

export const metadata = { title: "Buat toko" };

export default async function NewStorePage() {
  const g = await consoleGate("/admin/stores/new");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        back={{ href: "/admin/stores", label: "Semua toko" }}
        title="Buat toko"
        description="Toko langsung aktif dan masa cobanya mulai saat dibuat."
      />
      <ConsoleSection
        id="toko-baru"
        title="Identitas toko dan pemilik"
        split
        description="Akun terdaftar langsung jadi pemilik; yang belum punya menerima undangan 7 hari."
      >
        <KeepForm action={createStoreAction} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="name">Nama toko</Label>
            <Input id="name" name="name" required maxLength={200} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="slug">Alamat link</Label>
            <Input id="slug" name="slug" required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" aria-describedby="slug-help" placeholder="toko-c" />
            <p id="slug-help" className="text-xs text-muted-foreground">Jadi alamat toko di internet: huruf kecil, angka, dan tanda hubung.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ownerEmail">Email pemilik</Label>
            <Input id="ownerEmail" name="ownerEmail" type="email" required autoComplete="off" aria-describedby="owner-help" />
            <p id="owner-help" className="text-xs text-muted-foreground">Jangan pakai email staf Owner console; kodenya tidak berlaku di Seller Admin.</p>
          </div>
          {g.caps.includes("billing.manage") && (
            <details className="group text-sm">
              <summary className="inline-flex min-h-6 w-fit cursor-pointer items-center font-medium max-sm:min-h-11">Toko VIP, gratis</summary>
              <fieldset className="mt-3 grid gap-4" data-testid="new-store-vip">
                <legend className="sr-only">Toko VIP, gratis</legend>
                <label className={checkRowClass}>
                  <Checkbox name="vip" className="mt-0.5" />
                  <span>Ajukan toko ini sebagai VIP. Masa coba berjalan sampai orang kedua menyetujuinya.</span>
                </label>
                <VipFields optional />
              </fieldset>
            </details>
          )}
          <div>
            <SubmitButton pendingText="Membuat…">Buat toko</SubmitButton>
          </div>
        </KeepForm>
      </ConsoleSection>
    </section>
  );
}
