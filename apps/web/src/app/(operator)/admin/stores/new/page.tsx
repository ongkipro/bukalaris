import { ConsoleSection } from "@/components/console-section";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { AccessDenied } from "../../access-denied";
import { createStoreAction } from "../actions";

export const metadata = { title: "Buat toko" };

export default async function NewStorePage({ searchParams }: PageProps<"/admin/stores/new">) {
  const g = await consoleGate("/admin/stores/new");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { error } = await searchParams;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        back={{ href: "/admin/stores", label: "Semua toko" }}
        title="Buat toko"
        description="Toko langsung aktif dan masa percobaannya mulai saat dibuat."
      />
      <Notice error={error} />
      <ConsoleSection
        id="toko-baru"
        title="Identitas toko dan pemilik"
        split
        description="Akun terdaftar langsung jadi pemilik; yang belum punya menerima undangan 7 hari."
      >
        <form action={createStoreAction} className="grid gap-4">
          <CsrfField />
          <div className="grid gap-2">
            <Label htmlFor="name">Nama toko</Label>
            <Input id="name" name="name" required maxLength={200} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="slug">Slug</Label>
            <Input id="slug" name="slug" required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" aria-describedby="slug-help" placeholder="toko-c" />
            <p id="slug-help" className="text-xs text-muted-foreground">Alamat toko: huruf kecil, angka dan tanda hubung.</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ownerEmail">Email pemilik</Label>
            <Input id="ownerEmail" name="ownerEmail" type="email" required autoComplete="off" aria-describedby="owner-help" />
            <p id="owner-help" className="text-xs text-muted-foreground">Jangan pakai email staf Owner console; kodenya tidak berlaku di Seller Admin.</p>
          </div>
          <div>
            <SubmitButton pendingText="Membuat…">Buat toko</SubmitButton>
          </div>
        </form>
      </ConsoleSection>
    </section>
  );
}
