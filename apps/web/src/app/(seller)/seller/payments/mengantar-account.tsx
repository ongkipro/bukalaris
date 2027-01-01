import { CopyButton } from "@/components/copy-button";
import { Disclosure } from "@/components/disclosure";
import { KeepForm } from "@/components/keep-form";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { tanggal } from "@/lib/format";
import { MENGANTAR_CONSENT_TEXT, MENGANTAR_CONSENT_VERSION, type MengantarAccountView } from "@bukalaris/db";
import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";
import { ResultWatch } from "../orders/[id]/result-watch";
import { cancelMengantarRequestAction, reconnectMengantarAction, requestMengantarAction, wakeMengantarRequestAction } from "./actions";
import { environmentLabel, requestFieldLabel, requestStateText, requestStopText } from "./labels";

// T-241 (ADR-0018): the two ways to a connected Mengantar account, side by side. Which one is open stands in the address (`?cara=`), so it works
// without JavaScript and a refused form stays open.

export type Way = "buat" | "kunci" | undefined;
const WAIT = ["queued", "unknown", "key_pending"];
const link = "inline-flex min-h-6 items-center font-medium underline underline-offset-4 max-sm:min-h-11";
const Code = ({ id }: { id: string }) => (
  <div className="grid gap-2">
    <Label htmlFor={id}>Kode verifikasi dua langkah (6 angka)</Label>
    <Input id={id} name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="sm:max-w-48" />
  </div>
);

/** A request that is not finished: what happens now and what the owner can do. */
export function RequestProgress({ view }: { view: MengantarAccountView }) {
  const r = view.request;
  if (!r || !(WAIT.includes(r.state) || r.state === "restricted")) return null;
  const waiting = WAIT.includes(r.state);
  return (
    <div className="grid gap-3 rounded-lg bg-canvas p-4 text-sm" data-testid="mengantar-request" data-state={r.state}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Akun Mengantar dari Bukalaris</h3>
        <StatusBadge label={!waiting ? "Perlu dicek" : view.available ? "Sedang diproses" : "Ditunda"} tone={waiting && view.available ? "secondary" : "warning"} />
      </div>
      <p>{waiting && !view.available ? "Pembuatan akun sedang dihentikan sementara. Permintaanmu tersimpan dan dilanjutkan otomatis." : (r.resultCode && requestStopText[r.resultCode]) || requestStateText[r.state]}</p>
      <p className="text-muted-foreground [overflow-wrap:anywhere]">Diminta {tanggal(r.createdAt)}{r.email && <>, dengan email {r.email}</>}.</p>
      {waiting && view.available && <ResultWatch stamp={r.state} waiting="Halaman ini diperbarui otomatis." late="Belum selesai. Kamu boleh menutup halaman ini; kami kirim email kalau sudah terhubung." />}
      {waiting && (
        <div className="flex flex-wrap gap-2">
          {view.available && (
            <form action={wakeMengantarRequestAction} aria-label="Cek permintaan akun lagi">
              <CsrfField />
              <SubmitButton variant="outline" pendingText="Mengecek…">Cek lagi</SubmitButton>
            </form>
          )}
          {r.state === "queued" && (
            <form action={cancelMengantarRequestAction} aria-label="Batalkan permintaan akun">
              <CsrfField />
              <SubmitButton variant="ghost" pendingText="Membatalkan…">Batalkan</SubmitButton>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/** Why the last request gave no account; the way out is one of the two choices below it. */
function LastResult({ view }: { view: MengantarAccountView }) {
  const r = view.request;
  if (!r || (r.state !== "email_taken" && r.state !== "needs_input" && !(r.state === "closed" && r.resultCode === "owner_changed"))) return null;
  return (
    <p role="note" className="rounded-lg bg-warning-soft px-4 py-3 text-sm [overflow-wrap:anywhere]" data-testid="mengantar-result" data-state={r.state}>
      {r.state === "email_taken" ? <>Email {r.email ?? "pemilik"} sudah terdaftar di Mengantar. Masuk ke akun itu, lalu tempel kuncinya di sini.</>
        : r.state === "needs_input" ? <>Mengantar menolak {r.resultField ? requestFieldLabel[r.resultField] : "data"} yang dikirim. Periksa lagi, lalu kirim ulang.</>
        : requestStopText.owner_changed}
    </p>
  );
}

const Choice = ({ href, on, title, children }: { href: string; on: boolean; title: string; children: ReactNode }) => (
  <Link href={href} scroll={false} aria-current={on ? "true" : undefined} className={cn("grid content-start gap-1 rounded-lg border p-4 text-sm hover:bg-muted", on && "border-primary bg-canvas ring-1 ring-primary")}>
    <span className="font-semibold">{title}</span>
    <span className="text-muted-foreground">{children}</span>
  </Link>
);

/** Not connected and the offer is open: two equal choices, and below them the form of the chosen one. */
export function ConnectChoices({ view, way, keyForm, requestForm }: { view: MengantarAccountView; way: Way; keyForm: ReactNode; requestForm: ReactNode }) {
  const again = Boolean(view.reconnect?.length);
  const at = (w: "buat" | "kunci") => `/seller/payments?buka=mengantar&cara=${w}#mengantar`;
  return (
    <div className="grid min-w-0 gap-4">
      <LastResult view={view} />
      {view.available && (
        <nav aria-label="Cara menghubungkan Mengantar" className="grid gap-3 sm:grid-cols-2">
          <Choice href={at("buat")} on={way === "buat"} title={again ? "Sambungkan lagi" : "Buatkan akun Mengantar"}>{again ? "Pakai akun yang dulu dibuat lewat Bukalaris." : "Belum punya akun? Kami buatkan atas namamu."}</Choice>
          <Choice href={at("kunci")} on={way === "kunci"} title="Saya sudah punya akun">Tempel kunci API dari akun Mengantar-mu.</Choice>
        </nav>
      )}
      {(!view.available || way === "kunci") && keyForm}
      {view.available && way === "buat" && requestForm}
    </div>
  );
}

export function RequestForm({ name, email, verified, phone }: { name: string; email: string; verified: boolean; phone: string }) {
  if (!verified) return <p className="text-sm" data-testid="verify-email">Verifikasi dulu email {email} di <Link href="/account/security?next=/seller/payments" className={link}>Keamanan akun</Link>. Akun hanya dibuat dengan email yang terbukti milikmu.</p>;
  return (
    <KeepForm action={requestMengantarAction} className="grid gap-4" aria-label="Minta dibuatkan akun Mengantar">
      <input type="hidden" name="textVersion" value={MENGANTAR_CONSENT_VERSION} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="mengantar-name">Nama</Label>
          <Input id="mengantar-name" name="name" defaultValue={name} required minLength={3} maxLength={100} autoComplete="name" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="mengantar-phone">Nomor HP</Label>
          <Input id="mengantar-phone" name="phone" type="tel" inputMode="tel" defaultValue={phone} required maxLength={40} autoComplete="tel" placeholder="0812xxxxxxxx" />
        </div>
        <div className="grid gap-1 text-sm sm:col-span-2">
          <p className="font-medium">Email untuk masuk ke Mengantar</p>
          <p className="[overflow-wrap:anywhere]" data-testid="mengantar-email">{email}</p>
          <p className="text-xs text-muted-foreground">Email akunmu yang sudah terverifikasi. Satu email hanya untuk satu akun Mengantar.</p>
        </div>
      </div>
      <Disclosure title="Lingkungan" meta={environmentLabel.production}>
        <NativeSelect name="environment" defaultValue="production" aria-label="Lingkungan" className="sm:max-w-64">
          <option value="production">{environmentLabel.production}</option>
          <option value="sandbox">{environmentLabel.sandbox}</option>
        </NativeSelect>
      </Disclosure>
      <fieldset className="grid min-w-0 gap-3 text-sm">
        <legend className="mb-2 font-medium">Persetujuanmu</legend>
        <label className="flex min-h-11 items-start gap-2.5 sm:min-h-6">
          <Checkbox name="consent" required className="mt-0.5" />
          <span>{MENGANTAR_CONSENT_TEXT.data}</span>
        </label>
        <label className="flex min-h-11 items-start gap-2.5 sm:min-h-6">
          <Checkbox name="terms" required className="mt-0.5" />
          <span>{MENGANTAR_CONSENT_TEXT.terms}</span>
        </label>
        <p className="flex flex-wrap gap-x-4">
          <a href="https://www.mengantar.com/terms/" target="_blank" rel="noreferrer" className={link}>Baca Syarat Mengantar<span className="sr-only"> (tab baru)</span></a>
          <a href="https://www.mengantar.com/privacy-policy/" target="_blank" rel="noreferrer" className={link}>Baca Kebijakan Privasi Mengantar<span className="sr-only"> (tab baru)</span></a>
        </p>
      </fieldset>
      <Code id="mengantar-request-code" />
      <SubmitButton className="justify-self-start" pendingText="Mengirim…">Buatkan akun</SubmitButton>
    </KeepForm>
  );
}

export function ReconnectForm({ environments, connected }: { environments: ("sandbox" | "production")[]; connected: boolean }) {
  return (
    <KeepForm action={reconnectMengantarAction} className="grid gap-4" aria-label="Sambungkan lagi akun Mengantar">
      <p className="text-sm text-muted-foreground">
        Bukalaris mengambil kunci terbaru dari akunmu di Mengantar.{connected && " Kunci lama dilepas dulu, jadi pembeli belum bisa pesan barang fisik sampai tersambung, akun dikonfirmasi khusus toko ini, dan alamat jemput disimpan lagi."}
      </p>
      {environments.length === 1 ? <input type="hidden" name="environment" value={environments[0]} /> : (
        <div className="grid gap-2">
          <Label htmlFor="mengantar-again-env">Lingkungan</Label>
          <NativeSelect id="mengantar-again-env" name="environment" className="sm:max-w-64">{environments.map((e) => <option key={e} value={e}>{environmentLabel[e]}</option>)}</NativeSelect>
        </div>
      )}
      <Code id="mengantar-again-code" />
      <SubmitButton className="justify-self-start" pendingText="Mengirim…">Sambungkan lagi</SubmitButton>
    </KeepForm>
  );
}

/** Connected through a request: whose login it is, and how the owner gets in for the first time. */
export function FirstLogin({ email }: { email: string }) {
  return (
    <Disclosure title="Cara masuk ke akun Mengantar-mu">
      <ol className="grid list-decimal gap-2 pl-5">
        <li>Buka <a href="https://www.mengantar.com/" target="_blank" rel="noreferrer" className={link}>mengantar.com<span className="sr-only"> (tab baru)</span></a>, lalu pilih masuk.</li>
        <li>Pilih lupa kata sandi dan isi email ini: <span className="inline-flex flex-wrap items-center gap-2"><span className="font-medium [overflow-wrap:anywhere]" data-testid="mengantar-login">{email}</span><CopyButton daily value={email} label="email" /></span></li>
        <li>Buat kata sandi dari email yang masuk. Bukalaris tidak tahu dan tidak menyimpan kata sandimu.</li>
      </ol>
      <p className="text-muted-foreground">Saldo dan uang COD-mu ada di akun itu.</p>
    </Disclosure>
  );
}
