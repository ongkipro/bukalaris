import { ConfirmSubmit } from "@/components/confirm-submit";
import { Facts } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { HashTarget } from "@/components/hash-target";
import { KeepForm } from "@/components/keep-form";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CsrfField } from "@/lib/auth-csrf-form";
import { channelName } from "@/lib/billing";
import { currentUser, sellerScope } from "@/lib/context";
import { BANKS } from "@/lib/finance";
import { tanggal, tanggalSaja } from "@/lib/format";
import { BANK_ACCOUNT_MAX, can, gatewayEnabled, getStoreSettings, mengantarAccountRequest, sellerBankTransfer, sellerPaymentPreferences, sellerProviderAccounts, sellerTermsStatus, type BankTransferState, type MengantarAccountView, type PaymentAccountDetails, type PaymentPreferences, type ProviderAccountView, type Readiness, type SellerTermsStatus } from "@bukalaris/db";
import Link from "next/link";
import type { ReactNode } from "react";
import { acceptSellerTermsAction, addBankAccountAction, checkProviderNowAction, removeBankAccountAction, removeProviderKeyAction, saveBankTransferSettingsAction, savePaymentDetailsAction, savePaymentPreferencesAction, saveProviderKeyAction } from "./actions";
import { Disclosure } from "@/components/disclosure";
import { ConnectChoices, FirstLogin, ReconnectForm, RequestForm, RequestProgress, type Way } from "./mengantar-account";
import { checkLabel, environmentLabel, feeBearerLabel, gapHref, gapLabel, providerName, savedLabel } from "./labels";

export const metadata = { title: "Akun & rekening — Bukalaris" };

// SC-32 (T-104): the store's own Mengantar and (when enabled) AutoLaris accounts, plus seller bank accounts and terms.
// The page shows only the connected state, the environment, a masked hint and the last check; a stored key is never sent to the browser.
// Owner only (`integrations.manage`).

export default async function ProviderAccountsPage({ searchParams }: PageProps<"/seller/payments">) {
  const scope = await sellerScope();
  const { error, saved, buka, cara } = await searchParams;
  if (!can(scope, "integrations.manage"))
    return (
      <section className="grid max-w-4xl gap-6">
        <PageHeader title="Akun & rekening" />
        <EmptyState kind="none" title="Hanya untuk pemilik toko" data-testid="providers-denied" />
      </section>
    );
  const hasGateway = gatewayEnabled();
  const courierFirst = mengantarAccountRequest(scope); // before the accounts below: see the order in the service
  const [data, prefs, bank, terms, user, courier, settings] = await Promise.all([
    courierFirst.then(() => sellerProviderAccounts(scope)),
    hasGateway ? sellerPaymentPreferences(scope) : Promise.resolve(null),
    sellerBankTransfer(scope),
    sellerTermsStatus(scope),
    currentUser(),
    courierFirst,
    getStoreSettings(scope),
  ]);
  const mfa = !!user?.twoFactorEnabled;
  const savedKey = typeof saved === "string" ? saved : undefined;
  // One step is open: the one whose form was refused (`?buka=`), else the first that is not finished.
  const failed = error && typeof buka === "string" ? buka : undefined;
  const open = typeof buka === "string" ? buka
    : !terms.acceptedCurrent ? "syarat-penjual"
    : !bank.ready ? "rekening"
    : !data.readiness.shipping.ready ? "mengantar"
    : hasGateway && !data.readiness.qrisVa.ready ? "autolaris" : undefined;
  const steps = [terms.acceptedCurrent, bank.ready, data.readiness.shipping.ready, ...(hasGateway ? [data.readiness.qrisVa.ready] : [])];
  const doneSteps = steps.filter(Boolean).length;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader
        title="Akun & rekening"
        badge={<StatusBadge label={doneSteps === steps.length ? "Semua siap" : `${doneSteps} dari ${steps.length} siap`} tone={doneSteps === steps.length ? "success" : "warning"} />}
        description="Uang pembeli masuk langsung ke akunmu, bukan ke Bukalaris."
      />
      <Notice error={error} saved={savedKey} savedText={savedKey ? savedLabel[savedKey] : undefined} />

      {!mfa && (
        <p role="note" className="rounded-lg bg-warning-soft px-4 py-3 text-sm" data-testid="mfa-needed">
          Kunci dan rekening baru bisa disimpan setelah verifikasi dua langkah aktif.{" "}
          <Link href="/account/security?next=/seller/payments" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 max-sm:min-h-11">Aktifkan di Keamanan akun</Link>
        </p>
      )}

      {data.readiness.canOpen
        ? <p className="text-sm text-muted-foreground" data-testid="readiness-open">Sudah ada cara bayar yang siap.</p>
        : <p role="note" className="rounded-lg bg-warning-soft px-4 py-3 text-sm" data-testid="readiness-open">Belum ada cara bayar yang jalan. Nyalakan transfer bank atau COD.</p>}

      <div data-panel className="divide-y rounded-xl bg-card px-4 sm:px-6" data-testid="readiness">
        {/* Keys and accounts are refused until the terms are accepted, so they come first until then. */}
        {!terms.acceptedCurrent && <TermsStep terms={terms} open={open === "syarat-penjual"} />}
        <BankStep bank={bank} mfa={mfa} open={open === "rekening"} failed={failed === "rekening"} />
        <ProviderStep
          account={data.mengantar}
          courier={{ view: courier, way: cara === "buat" || cara === "kunci" ? cara : undefined, name: user?.name ?? "", email: user?.email ?? "", verified: !!user?.emailVerified, phone: settings.whatsapp ?? "" }}
          mfa={mfa}
          readiness={data.readiness.shipping}
          open={open === "mengantar"}
          failed={failed === "mengantar"}
          title="Akun Mengantar"
          intro="Pakai akun Mengantar baru, khusus untuk toko ini."
        />
        {hasGateway && (
          <ProviderStep
            account={data.autolaris}
            mfa={mfa}
            readiness={data.readiness.qrisVa}
            open={open === "autolaris"}
            failed={failed === "autolaris"}
            title="Bayar online (QRIS/VA)"
            intro="Minta profil khusus pembayaran ke AutoLaris, lalu masukkan kunci API H2H-nya."
          >
            {(data.autolaris.connected || data.details !== null) && <DetailsForm details={data.details} failed={failed === "autolaris"} />}
            {prefs?.preferences && <PreferencesForm preferences={prefs.preferences} channels={prefs.channels} />}
            {can(scope, "finance.confirm_payment") && (
              <p className="text-sm">
                <Link href="/seller/payments/transactions" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 max-sm:min-h-11" data-testid="transactions-link">Transaksi pembayaran AutoLaris</Link>
              </p>
            )}
          </ProviderStep>
        )}
        {terms.acceptedCurrent && <TermsStep terms={terms} open={open === "syarat-penjual"} />}
      </div>
      <HashTarget />
    </section>
  );
}

/** One part of the setup: closed it is one line with what is set now, and "Ubah" opens it. Native `details`, so it works without JavaScript. */
function Step({ id, title, value, status, open, testId, verb = "Ubah", children }: { id: string; title: ReactNode; value: ReactNode; status: ReactNode; open: boolean; testId?: string; /** What opening it is for. */ verb?: string; children: ReactNode }) {
  return (
    <details id={id} open={open} className="group/step scroll-mt-24" data-testid={testId}>
      <summary className="flex min-h-16 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 py-3 outline-offset-2 [&::-webkit-details-marker]:hidden">
        <div className="grid min-w-0 flex-1 basis-40 gap-0.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{value}</p>
        </div>
        <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {status}
          <span aria-hidden className="min-w-10 text-right text-sm font-medium text-primary underline-offset-4 group-open/step:hidden group-hover/step:underline">{verb}</span>
          <span aria-hidden className="hidden min-w-10 text-right text-sm font-medium text-muted-foreground group-open/step:block">Tutup</span>
        </span>
      </summary>
      <div className="grid min-w-0 gap-4 pt-1 pb-6">{children}</div>
    </details>
  );
}
const Ready = ({ ready, ...props }: { ready: boolean; "data-testid"?: string }) => <StatusBadge label={ready ? "Siap" : "Belum siap"} tone={ready ? "success" : "warning"} {...props} />;

/** In place of a form that asks for a code: nobody has one before the second step is on (N-04). The actions check the code themselves. */
const TurnOnMfa = ({ to }: { to: string }) => (
  <p className="text-sm" data-testid="mfa-link">
    <Link href="/account/security?next=/seller/payments" className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 max-sm:min-h-11">Aktifkan verifikasi dua langkah</Link> dulu untuk {to}.
  </p>
);

/** T-241: what the two ways to a Mengantar account need. */
type Courier = { view: MengantarAccountView; way: Way; name: string; email: string; verified: boolean; phone: string };

function ProviderStep({ account, courier, mfa, readiness, title, intro, open, failed, children }: { account: ProviderAccountView; courier?: Courier; mfa: boolean; readiness: Readiness; title: string; intro: string; open: boolean; failed: boolean; children?: ReactNode }) {
  const p = account.provider;
  const name = providerName[p];
  const test = account.environment === "sandbox";
  const view = courier?.view;
  const running = Boolean(view?.request && ["queued", "unknown", "key_pending", "restricted"].includes(view.request.state));
  const reconnect = view?.reconnect ?? [];
  const keyForm = mfa ? <KeyForm account={account} /> : <TurnOnMfa to="menyimpan kunci" />;
  const listed = readiness.missing.filter((gap, i) => i > 0 || Boolean(gapHref[gap]));
  return (
    <Step
      id={p}
      testId={p === "mengantar" ? "readiness-shipping" : "readiness-payment"}
      title={title}
      open={open}
      value={readiness.ready ? `${name}, kunci ${account.keyHint}${test ? ", uji coba" : ""}` : readiness.missing[0] ? gapLabel[readiness.missing[0]] : intro}
      status={<Ready ready={readiness.ready} />}
    >
      <div className="grid min-w-0 gap-4" data-testid={`provider-${p}`}>
        {/* The line above holds the first gap as text: a link there would sit inside the control that folds the step. */}
        {listed.length > 0 && (
          <ul className="grid gap-1 text-sm text-muted-foreground" aria-label="Yang belum selesai" data-testid={`${p}-gaps`}>
            {listed.map((gap) => (
              <li key={gap}>{gapHref[gap] ? <Link href={gapHref[gap]} className="inline-flex min-h-6 items-center text-foreground underline underline-offset-4 max-sm:min-h-11">{gapLabel[gap]}</Link> : gapLabel[gap]}</li>
            ))}
          </ul>
        )}
        {!account.connected && <p className="text-sm text-muted-foreground">{intro}</p>}
        <Facts
          columns={3}
          items={[
            [`Akun ${name}`, <StatusBadge key="s" data-testid={`${p}-status`} label={account.connected ? "Terhubung" : "Belum terhubung"} tone={account.connected ? "success" : "secondary"} />],
            ["Kunci", <span key="k" className="font-mono" data-testid={`${p}-hint`}>{account.keyHint ?? "—"}</span>],
            account.connected ? ["Cek terakhir", <span key="c" data-testid={`${p}-last-check`}>{account.lastCheckedAt ? `${tanggal(account.lastCheckedAt)} · ${checkLabel[account.lastResult ?? ""] ?? "—"}` : "Belum pernah"}</span>] : null,
            test ? ["Lingkungan", <span key="e" data-testid={`${p}-environment`}>{environmentLabel.sandbox}</span>] : null,
          ]}
        />
      {account.connected ? (
        <div className="grid min-w-0 gap-3">
          <form action={checkProviderNowAction} aria-label={`Cek kunci ${name}`}>
            <CsrfField />
            <input type="hidden" name="provider" value={p} />
            <SubmitButton variant="outline" pendingText="Mengecek…">Cek sekarang</SubmitButton>
          </form>
          {view?.viaRequest && view.request?.email && <FirstLogin email={view.request.email} />}
          {view?.viaRequest && reconnect.length > 0 && (
            <Disclosure title="Sambungkan lagi dengan kunci terbaru" open={account.lastResult === "AUTH_FAILED"}>
              {mfa ? <ReconnectForm environments={reconnect} connected /> : <TurnOnMfa to="menyambungkan lagi" />}
            </Disclosure>
          )}
          {/* An error opens the folded forms of its step; a key whose last check failed stays open too. */}
          <Disclosure title="Ganti atau hapus kunci" open={failed || (account.lastResult !== "ready" && reconnect.length === 0)}>
            {mfa ? <div className="grid gap-4">
              <KeyForm account={account} />
              <form action={removeProviderKeyAction} className="mt-2 flex flex-wrap items-end gap-2" aria-label={`Hapus kunci ${name}`}>
                <CsrfField />
                <input type="hidden" name="provider" value={p} />
                <div className="grid gap-2">
                  <Label htmlFor={`${p}-remove-code`}>Kode verifikasi</Label>
                  <Input id={`${p}-remove-code`} name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="w-32" />
                </div>
                <ConfirmSubmit variant="destructive" message={`Hapus kunci ${name}? Toko tidak bisa memakai akun ini sampai kunci baru dihubungkan.${view?.viaRequest ? " Akun, saldo dan uang COD-mu tetap ada di Mengantar. Status paket yang sedang jalan tidak diperbarui lagi di Bukalaris." : ""}`}>Hapus kunci</ConfirmSubmit>
              </form>
            </div> : <TurnOnMfa to="mengganti atau menghapus kunci" />}
          </Disclosure>
        </div>
      ) : view && running ? (
        <div className="grid min-w-0 gap-3">
          <RequestProgress view={view} />
          <Disclosure title="Pakai kunci dari akun sendiri" open={courier?.way === "kunci"}>
            <p className="text-sm text-muted-foreground">Permintaan akun ditutup begitu kuncimu tersimpan.</p>
            {keyForm}
          </Disclosure>
        </div>
      ) : courier && view ? (
        <ConnectChoices view={view} way={courier.way} keyForm={keyForm} requestForm={!mfa ? <TurnOnMfa to="minta dibuatkan akun" /> : reconnect.length > 0 ? <ReconnectForm environments={reconnect} connected={false} /> : <RequestForm {...courier} />} />
      ) : keyForm}
      {children}
      </div>
    </Step>
  );
}

function KeyForm({ account }: { account: ProviderAccountView }) {
  const p = account.provider;
  const name = providerName[p];
  return (
    <KeepForm key={account.revision} action={saveProviderKeyAction} className="grid gap-3 sm:grid-cols-2 [&>[role=alert]]:sm:col-span-2" aria-label={`Simpan kunci ${name}`}>
      <input type="hidden" name="provider" value={p} />
      <div className="grid gap-2">
        <Label htmlFor={`${p}-env`}>Lingkungan</Label>
        {/* A new courier account is a real one: its key is refused under Sandbox, and orders of a Sandbox account are test orders no figure counts. */}
        <NativeSelect id={`${p}-env`} name="environment" defaultValue={account.environment ?? (p === "mengantar" ? "production" : "sandbox")}>
          <option value="sandbox">{environmentLabel.sandbox}</option>
          <option value="production">{environmentLabel.production}</option>
        </NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${p}-key`}>{account.connected ? "Kunci API baru (opsional)" : "Kunci API"}</Label>
        <Input id={`${p}-key`} name="apiKey" type="password" autoComplete="new-password" spellCheck={false} required={!account.connected} maxLength={512} aria-describedby={`${p}-key-help`} />
      </div>
      <p id={`${p}-key-help`} className="text-xs text-muted-foreground sm:col-span-2">
        {account.connected ? "Kosongkan untuk tetap memakai kunci tersimpan. Kunci baru tidak ditampilkan lagi setelah disimpan." : "Kunci tidak ditampilkan lagi setelah disimpan."}
      </p>
      {p === "mengantar" && (
        <details className="text-xs text-muted-foreground sm:col-span-2">
          <summary className="inline-flex min-h-6 w-fit cursor-pointer items-center py-1 max-sm:min-h-11">Selengkapnya</summary>
          Biarkan semua izin bawaan kunci aktif. Kalau dibatasi per IP, minta CS Mengantar mengizinkan IP server Bukalaris.
        </details>
      )}
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor={`${p}-code`}>Kode verifikasi dua langkah (6 angka)</Label>
        <Input id={`${p}-code`} name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="sm:max-w-48" />
      </div>
      {account.connected && p === "mengantar" ? (
        <ConfirmSubmit className="justify-self-start" title="Ganti kunci?" message="Pembeli belum bisa pesan barang fisik sampai akun dikonfirmasi khusus toko ini dan alamat jemput disimpan lagi.">Simpan dan cek</ConfirmSubmit>
      ) : (
        <SubmitButton className="justify-self-start" pendingText="Mengecek…">Simpan dan cek</SubmitButton>
      )}
    </KeepForm>
  );
}

function DetailsForm({ details, failed }: { details: PaymentAccountDetails | null; failed: boolean }) {
  const complete = !!(details?.originAreaId && details.destinationAreaId && details.shipperEmail && details.senderAddress && details.paymentOnlyConfirmedAt);
  return (
    <Disclosure title={<span>Data akun AutoLaris</span>} meta={<StatusBadge label={complete ? "Lengkap" : "Belum lengkap"} tone={complete ? "success" : "warning"} />} open={failed || !complete}>
      <form action={savePaymentDetailsAction} className="grid gap-3 sm:grid-cols-2" aria-label="Data akun AutoLaris">
        <CsrfField />
        <div className="grid gap-2">
          <Label htmlFor="originAreaId">ID area asal</Label>
          <Input id="originAreaId" name="originAreaId" defaultValue={details?.originAreaId ?? ""} required maxLength={64} pattern="[A-Za-z0-9_\-]{1,64}" autoComplete="off" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="destinationAreaId">ID area tujuan</Label>
          <Input id="destinationAreaId" name="destinationAreaId" defaultValue={details?.destinationAreaId ?? ""} required maxLength={64} pattern="[A-Za-z0-9_\-]{1,64}" autoComplete="off" />
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="shipperEmail">Email pengirim</Label>
          <Input id="shipperEmail" name="shipperEmail" type="email" defaultValue={details?.shipperEmail ?? ""} required maxLength={254} />
        </div>
        <div className="grid gap-2 sm:col-span-2">
          <Label htmlFor="senderAddress">Alamat pengirim</Label>
          <Textarea id="senderAddress" name="senderAddress" rows={2} defaultValue={details?.senderAddress ?? ""} required minLength={10} maxLength={500} />
        </div>
        <label className="flex min-h-11 items-start gap-2.5 py-2 text-sm sm:col-span-2 sm:min-h-6 sm:py-0">
          <Checkbox name="paymentOnly" defaultChecked={!!details?.paymentOnlyConfirmedAt} className="mt-0.5" />
          <span>AutoLaris sudah memasang profil khusus pembayaran di akun ini (dipakai untuk pembayaran saja, bukan pengiriman).</span>
        </label>
        <SubmitButton className="justify-self-start">Simpan data</SubmitButton>
      </form>
    </Disclosure>
  );
}

// T-106 (ADR-0013 section 4, decision 18): the seller's AutoLaris switch, excluded channels and who bears the payment fee. Locked channels are
// shown but cannot be chosen (the platform never offers them).
function PreferencesForm({ preferences, channels }: { preferences: PaymentPreferences; channels: { code: string; locked: boolean }[] }) {
  return (
    <form action={savePaymentPreferencesAction} className="mt-2 grid gap-4" aria-label="Pengaturan pembayaran AutoLaris" data-testid="payment-preferences">
      <CsrfField />
      <h3 className="text-sm font-semibold">Pengaturan pembayaran</h3>
      <label className="flex min-h-11 items-start gap-2.5 py-2 text-sm sm:min-h-6 sm:py-0">
        <Checkbox name="enabled" defaultChecked={preferences.enabled} className="mt-0.5" />
        <span>Terima pembayaran QRIS/VA lewat AutoLaris di checkout</span>
      </label>
      <fieldset className="grid min-w-0">
        <legend className="mb-1 text-sm font-medium">Metode yang tidak ditawarkan ke pembeli</legend>
        <div className="grid gap-x-4 sm:grid-cols-2">
          {channels.map((c) => (
            <label key={c.code} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
              <Checkbox name="excluded" value={c.code} disabled={c.locked} defaultChecked={c.locked || preferences.excludedChannels.includes(c.code)} />
              <span>{channelName(c.code)}</span>
              {c.locked && <span className="text-xs text-muted-foreground">dikunci Bukalaris</span>}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid min-w-0">
        <legend className="mb-1 text-sm font-medium">Biaya layanan pembayaran ditanggung</legend>
        {(["buyer", "seller"] as const).map((v) => (
          <label key={v} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
            <input type="radio" name="feeBearer" value={v} defaultChecked={preferences.feeBearer === v} className="size-4 accent-primary" />
            <span>{feeBearerLabel[v]}</span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">Berlaku untuk pesanan baru saja.</p>
      <SubmitButton className="justify-self-start">Simpan pengaturan</SubmitButton>
    </form>
  );
}

/**
 * T-113 (ADR-0013 decisions 35 to 39a): bank transfer to the store's own bank account. Up to five destination accounts; listing or removing one
 * needs the owner's fresh second factor (a code, turned into a single-use proof), and every change is audited. The switch and the payment window
 * apply to new orders; an order keeps the accounts it showed the buyer.
 */
function BankStep({ bank, mfa, open, failed }: { bank: BankTransferState; mfa: boolean; open: boolean; failed: boolean }) {
  return (
    <Step
      id="rekening"
      testId="readiness-bank"
      title="Rekening bank"
      open={open}
      value={bank.accounts.length === 0 ? "Tambahkan minimal satu rekening." : `${bank.accounts[0]!.bankCode} ${bank.accounts[0]!.accountNumber}${bank.accounts.length > 1 ? ` +${bank.accounts.length - 1} lagi` : ""}${bank.enabled ? "" : ", transfer bank dimatikan"}`}
      status={<Ready ready={bank.ready} />}
    >
      <div className="grid min-w-0 gap-4" data-testid="bank-transfer-settings">
      <p className="text-sm text-muted-foreground">Pesanan baru lunas setelah kamu cek mutasi dan konfirmasi dana masuk.</p>
      {bank.accounts.length > 0 ? (
        <ul className="divide-y text-sm" aria-label="Rekening tujuan" data-testid="bank-accounts">
          {bank.accounts.map((a) => (
            <li key={a.id} className="grid gap-2 py-3 first:pt-0">
              <span className="min-w-0 break-words">
                <span className="font-medium">{a.bankCode}</span> <span className="font-mono">{a.accountNumber}</span>
                <span className="block text-muted-foreground">a.n. {a.holderName}</span>
              </span>
              <Disclosure title="Hapus rekening ini" open={failed}>
                {mfa ? <form action={removeBankAccountAction} className="flex flex-wrap items-end gap-2" aria-label={`Hapus rekening ${a.bankCode} ${a.accountNumber}`}>
                  <CsrfField />
                  <input type="hidden" name="id" value={a.id} />
                  <div className="grid gap-1">
                    <Label htmlFor={`bank-remove-code-${a.id}`} className="text-xs">Kode verifikasi</Label>
                    <Input id={`bank-remove-code-${a.id}`} name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="w-32" />
                  </div>
                  <ConfirmSubmit variant="destructive" message={`Hapus rekening ${a.bankCode} ${a.accountNumber}? Pesanan yang sudah dibuat tetap menampilkan rekening ini.`}>Hapus</ConfirmSubmit>
                </form> : <TurnOnMfa to="menghapus rekening" />}
              </Disclosure>
            </li>
          ))}
        </ul>
      ) : (
        <p role="note" className="text-sm text-muted-foreground" data-testid="bank-accounts-empty">Belum ada rekening.</p>
      )}
      {bank.accounts.length === 0 ? (
        mfa ? <AddBankAccountForm key="0" /> : <TurnOnMfa to="menambah rekening" />
      ) : (
        bank.accounts.length < BANK_ACCOUNT_MAX && (
          <Disclosure title="Tambah rekening lain" open={failed}>
            {/* Keyed, so a saved account does not stay in the form. */}
            {mfa ? <AddBankAccountForm key={bank.accounts.map((a) => a.id).join()} /> : <TurnOnMfa to="menambah rekening" />}
          </Disclosure>
        )
      )}
      <form action={saveBankTransferSettingsAction} className="mt-2 grid gap-3 text-sm" aria-label="Pengaturan transfer bank">
        <CsrfField />
        <input type="hidden" name="revision" value={bank.revision} />
        <label className="flex min-h-11 items-center gap-2.5 sm:min-h-6">
          <Switch name="enabled" defaultChecked={bank.enabled} />
          Tawarkan transfer bank di checkout
        </label>
        <div className="grid gap-1.5">
          <label className="flex min-h-11 items-center gap-2.5 sm:min-h-6">
            <Switch name="uniqueCode" defaultChecked={bank.uniqueCode} aria-describedby="bank-code-help" />
            Tambah kode unik ke jumlah transfer
          </label>
          <p id="bank-code-help" className="text-xs text-muted-foreground">Pembeli transfer Rp{"\u00A0"}1 sampai Rp{"\u00A0"}999 lebih banyak supaya tiap transfer mudah dicocokkan. Uangnya masuk ke rekeningmu dan tidak dihitung sebagai penjualan. Berlaku untuk pesanan baru.</p>
        </div>
        <div className="grid gap-1.5 sm:max-w-64">
          <Label htmlFor="bank-window">Batas waktu bayar (jam)</Label>
          <Input id="bank-window" name="paymentWindowHours" type="number" min={1} max={168} required defaultValue={bank.paymentWindowHours} aria-describedby="bank-window-help" />
          <p id="bank-window-help" className="text-xs text-muted-foreground">Lewat batas, pesanan batal otomatis kecuali buktinya masih menunggu diperiksa.</p>
        </div>
        <SubmitButton variant="outline" className="sm:justify-self-start" pendingText="Menyimpan…">Simpan pengaturan</SubmitButton>
      </form>
      </div>
    </Step>
  );
}

function AddBankAccountForm() {
  return (
    <KeepForm action={addBankAccountAction} className="grid gap-3 text-sm" aria-label="Tambah rekening">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <Label htmlFor="bank-code">Bank</Label>
          <NativeSelect id="bank-code" name="bankCode" defaultValue="" required>
            <option value="" disabled>Pilih bank</option>
            {BANKS.map((b) => <option key={b} value={b}>{b}</option>)}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bank-number">Nomor rekening</Label>
          <Input id="bank-number" name="accountNumber" inputMode="numeric" pattern="[0-9]{5,24}" required autoComplete="off" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="bank-holder">Nama pemilik rekening</Label>
          <Input id="bank-holder" name="holderName" required minLength={2} maxLength={120} autoComplete="off" />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="bank-add-code">Kode verifikasi dua langkah (6 angka)</Label>
        <Input id="bank-add-code" name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" autoComplete="one-time-code" required className="sm:max-w-48" />
      </div>
      <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan…">Tambah rekening</SubmitButton>
    </KeepForm>
  );
}

/**
 * T-116 (PR-27): versioned seller terms for the seller-owned model. Always rendered as plain text (never HTML), marked as draft until an
 * adviser review is recorded for this version. The store owner must accept the current version before saving a provider key or bank account.
 */
function TermsStep({ terms, open }: { terms: SellerTermsStatus; open: boolean }) {
  const { current } = terms;
  const paragraphs = current.body.split("\n\n").filter(Boolean);
  const fullText = (
    <div className="grid gap-3">
      {current.isDraft ? (
        <p role="note" className="text-xs text-muted-foreground" data-testid="terms-draft-note">
          Masih draf: mode produksi baru bisa aktif setelah ditinjau penasihat privasi/hukum.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground" data-testid="terms-review-info">
          Ditinjau oleh {current.review!.adviserName} pada {current.review!.reviewedOn}.
        </p>
      )}
      <div tabIndex={0} role="region" aria-label="Isi syarat penjual" className="grid max-h-72 max-w-prose gap-2 overflow-y-auto rounded-lg border bg-canvas/50 p-3.5 text-sm leading-relaxed sm:max-h-96" data-testid="terms-body">
        {paragraphs.map((p, i) => (
          <p key={i} className="whitespace-pre-line">{p}</p>
        ))}
      </div>
    </div>
  );
  return (
    <Step
      id="syarat-penjual"
      testId="seller-terms"
      verb={terms.acceptedCurrent ? "Lihat" : "Setujui"}
      title={current.title}
      open={open}
      value={terms.acceptedCurrent ? <span data-testid="terms-accepted-info">Versi {current.version}, disetujui {tanggalSaja(terms.acceptedAt!)}</span> : `Versi ${current.version}, setujui dulu sebelum menyimpan kunci atau rekening`}
      status={
        <span className="flex flex-wrap gap-1.5">
          {current.isDraft ? <StatusBadge label="Draf" tone="warning" data-testid="terms-draft-badge" /> : <StatusBadge label="Sudah ditinjau penasihat" tone="success" data-testid="terms-reviewed-badge" />}
          <StatusBadge label={terms.acceptedCurrent ? "Disetujui" : "Belum disetujui"} tone={terms.acceptedCurrent ? "success" : "warning"} data-testid="terms-status-badge" />
        </span>
      }
    >
      {fullText}
      {!terms.acceptedCurrent && (
        <form action={acceptSellerTermsAction} className="grid gap-3" aria-label="Setujui syarat penjual">
          <CsrfField />
          <input type="hidden" name="version" value={current.version} />
          {terms.needsReacceptance && (
            <p role="note" className="text-xs text-muted-foreground" data-testid="terms-reaccept-note">
              Layanan tetap jalan; setujui versi {current.version} sebelum menyimpan kunci atau rekening baru.
            </p>
          )}
          <label className="flex min-h-11 items-start gap-2.5 sm:min-h-6">
            <Checkbox name="agreed" required className="mt-0.5" />
            <span>Saya membaca dan menyetujui syarat penjual versi {current.version} di atas (termasuk peran catatan Bukalaris, tanggung jawab akun penyedia dan data pembeli, serta hak atas konten produk digital).</span>
          </label>
          <SubmitButton className="sm:justify-self-start" pendingText="Menyimpan…">Setujui syarat penjual</SubmitButton>
        </form>
      )}
    </Step>
  );
}
