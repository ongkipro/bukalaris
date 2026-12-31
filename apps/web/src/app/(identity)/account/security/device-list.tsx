import { SubmitButton } from "@/components/submit-button";
import { CsrfField } from "@/lib/auth-csrf-form";
import { ownDevices } from "@/lib/context";
import { deviceName } from "@/lib/device.mts";
import { tanggal } from "@/lib/format";
import { endSignIns } from "./actions";

/** `?saved=` values of the password and device forms (`savedText` of the page's `Notice`). */
export const ACCOUNT_SAVED: Record<string, string> = {
  password: "Kata sandi diganti. Perangkat lain sudah keluar.",
  devices: "Perangkat sudah dikeluarkan.",
};

/** Where this account is signed in on this portal (C51), for AU-05 and the affiliate profile. Session ids only; tokens stay in the database. */
export async function DeviceList({ page, csrf }: { page: "/account/security" | "/affiliate/profile"; csrf?: string | null }) {
  const devices = await ownDevices();
  return (
    <div className="grid gap-3">
      <ul aria-label="Perangkat yang masuk" className="divide-y">
        {devices.map((d) => {
          const name = deviceName(d.userAgent);
          const since = `Masuk ${tanggal(d.createdAt)}`;
          return (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0">
              <div className="min-w-0">
                <p className="font-medium">{name}</p>
                <p className="text-muted-foreground">{since}</p>
              </div>
              {d.current ? (
                <p className="text-muted-foreground">Perangkat ini</p>
              ) : (
                <form action={endSignIns}>
                  <CsrfField token={csrf} />
                  <input type="hidden" name="page" value={page} />
                  <input type="hidden" name="session" value={d.id} />
                  <SubmitButton variant="outline" size="sm" className="max-sm:h-11" pendingText="Mengeluarkan…" aria-label={`Keluarkan ${name}, ${since}`}>Keluarkan</SubmitButton>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {devices.length > 2 && (
        <form action={endSignIns}>
          <CsrfField token={csrf} />
          <input type="hidden" name="page" value={page} />
          <SubmitButton variant="outline" className="max-sm:h-11" pendingText="Mengeluarkan…">Keluarkan semua perangkat lain</SubmitButton>
        </form>
      )}
    </div>
  );
}
