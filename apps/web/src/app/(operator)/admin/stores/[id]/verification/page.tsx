import { ConsoleSection, Facts } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SidePanel } from "@/components/side-panel";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { CsrfField } from "@/lib/auth-csrf-form";
import { consoleGate } from "@/lib/console-gate";
import { allowed, operator } from "@/lib/context";
import { tanggal } from "@/lib/format";
import { savedText } from "@/lib/governance";
import { activeVerificationReveals, hasPlatformCap, listVerifications, storeCases, storeChoices, type OperatorScope } from "@bukalaris/db";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AccessDenied } from "../../../access-denied";
import { OpenCasePanel } from "../../../cases/open-case-panel";
import { revealVerificationAction, reviewVerificationAction, submitVerificationAction } from "./actions";

const storeIdOf = (id: string) => (/^[1-9][0-9]{0,14}$/.test(id) ? Number(id) : undefined);
const storeOf = cache(async (op: OperatorScope, id: number) => (await storeChoices(op, "tenants.verify", { id })).chosen);

/** The store's name in the tab, for a reader who may open the page; the page itself runs the gate. */
export async function generateMetadata({ params }: PageProps<"/admin/stores/[id]/verification">) {
  const [{ op }, { id }] = await Promise.all([operator(), params]);
  const storeId = storeIdOf(id);
  const store = op && storeId && (await hasPlatformCap(op, "tenants.verify")) ? await storeOf(op, storeId) : null;
  return { title: store ? `Verifikasi · ${store.name}` : "Verifikasi toko" };
}
const STATUS_LABEL: Record<string, string> = { submitted: "Diajukan", in_review: "Ditinjau", verified: "Terverifikasi", rejected: "Ditolak", revoked: "Dicabut", expired: "Kedaluwarsa", not_started: "Belum dimulai" };
const STATUS_TONE: Record<string, "default" | "secondary" | "outline" | "destructive" | "success" | "warning"> = {
  submitted: "warning",
  in_review: "default",
  verified: "success",
  rejected: "destructive",
  revoked: "outline",
  expired: "secondary",
  not_started: "secondary",
};
const NEXT: Record<string, readonly [string, string][]> = {
  submitted: [["in_review", "Mulai tinjau"], ["verified", "Verifikasi"], ["rejected", "Tolak"]],
  in_review: [["verified", "Verifikasi"], ["rejected", "Tolak"]],
  verified: [["revoked", "Cabut"]],
};
const FIELD_LABEL = { verifiedName: "Nama", contactEmail: "Email kontak", contactPhone: "Telepon kontak" } as const;

export default async function StoreVerificationPage({ params, searchParams }: PageProps<"/admin/stores/[id]/verification">) {
  const g = await consoleGate("/admin/stores/[id]/verification");
  if (!g.ok) return <AccessDenied capability={g.capability} />;
  const { id } = await params;
  const { error, saved } = await searchParams;
  const storeId = storeIdOf(id);
  if (!storeId) notFound();
  const versions = await allowed(listVerifications(g.op, storeId));
  if (versions === undefined) return <AccessDenied capability="tenants.verify" />;
  const store = await storeOf(g.op, storeId);
  if (!store) notFound();
  const [canReveal, canCase] = await Promise.all([hasPlatformCap(g.op, "accounts.reveal"), hasPlatformCap(g.op, "cases.write")]);
  const [revealed, cases] = await Promise.all([canReveal ? allowed(activeVerificationReveals(g.op, storeId)) : [], canReveal ? allowed(storeCases(g.op, storeId)) : []]);
  const openCases = cases?.filter((c) => c.status !== "resolved" && c.status !== "closed") ?? [];
  const masked = versions.some((v) => v.maskedName || v.maskedEmail || v.maskedPhone);
  return (
    <section className="grid gap-6">
      <PageHeader
        back={{ href: `/admin/stores/${storeId}`, label: store.name }}
        title={`Verifikasi · ${store.name}`}
        description="Opsional; statusnya tidak menghalangi apa pun di toko."
        action={
          <>
            {canReveal && masked && openCases.length === 0 && canCase && <OpenCasePanel label="Buka kasus untuk toko ini" subjectKind="store" subjectId={String(storeId)} back={`/admin/stores/${storeId}/verification`} kind="verification" />}
            <SidePanel name="ajukan" title="Ajukan versi baru" description="Versi yang sudah diajukan tidak bisa diubah." trigger="Ajukan versi">
              <form action={submitVerificationAction.bind(null, storeId)} className={panelFormClass} aria-label="Ajukan versi baru">
                <PanelBody>
                  <CsrfField />
                  <div className="grid content-start gap-1.5">
                    <Label htmlFor="kind">Jenis</Label>
                    <NativeSelect id="kind" name="kind" defaultValue="identity">
                      <option value="identity">Identitas</option>
                      <option value="business">Usaha</option>
                    </NativeSelect>
                  </div>
                  <div className="grid content-start gap-1.5"><Label htmlFor="verifiedName">Nama (opsional)</Label><Input id="verifiedName" name="verifiedName" maxLength={200} autoComplete="off" /></div>
                  <div className="grid content-start gap-1.5"><Label htmlFor="contactEmail">Email kontak (opsional)</Label><Input id="contactEmail" name="contactEmail" type="email" maxLength={254} autoComplete="off" /></div>
                  <div className="grid content-start gap-1.5"><Label htmlFor="contactPhone">Telepon kontak (opsional)</Label><Input id="contactPhone" name="contactPhone" inputMode="tel" maxLength={32} autoComplete="off" /></div>
                  <div className="grid content-start gap-1.5"><Label htmlFor="registrationNumber">Nomor registrasi (opsional)</Label><Input id="registrationNumber" name="registrationNumber" maxLength={64} autoComplete="off" /></div>
                  <div className="grid content-start gap-1.5">
                    <Label htmlFor="evidenceRef">Referensi bukti (opsional)</Label>
                    <Input id="evidenceRef" name="evidenceRef" maxLength={120} aria-describedby="evidence-help" />
                    <p id="evidence-help" className="text-xs text-muted-foreground">Referensi saja, bukan gambar dokumen.</p>
                  </div>
                  <div className="grid gap-1.5"><Label htmlFor="reason">Alasan</Label><Input id="reason" name="reason" required minLength={5} maxLength={500} /></div>
                </PanelBody>
                <PanelFooter><SubmitButton pendingText="Menyimpan…">Simpan versi</SubmitButton></PanelFooter>
              </form>
            </SidePanel>
          </>
        }
      />
      <Notice error={error} saved={saved} savedText={savedText(saved)} />
      <ConsoleSection id="versi" title="Versi">
        {versions.length === 0 ? (
          <EmptyState title="Belum ada catatan verifikasi" />
        ) : (
          <ul className="divide-y text-sm">
            {versions.map((v) => {
              const shown = revealed?.filter((r) => r.versionId === v.id) ?? [];
              return (
                <li key={v.id} className="grid gap-4 py-5 first:pt-1" data-testid={`versi-${v.id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{v.kind === "identity" ? "Identitas" : "Usaha"} · versi {v.version}</h3>
                    <StatusBadge label={STATUS_LABEL[v.status] ?? v.status} tone={STATUS_TONE[v.status] ?? "outline"} />
                    <time dateTime={v.submittedAt.toISOString()} className="text-muted-foreground">{tanggal(v.submittedAt)}</time>
                  </div>
                  <Facts
                    columns={2}
                    items={[
                      ["Nama", shown.find((r) => r.field === "verifiedName")?.value ?? v.maskedName ?? "—"],
                      ["Email kontak", shown.find((r) => r.field === "contactEmail")?.value ?? v.maskedEmail ?? "—"],
                      ["Telepon kontak", shown.find((r) => r.field === "contactPhone")?.value ?? v.maskedPhone ?? "—"],
                      ["Nomor registrasi", v.hasRegistrationNumber ? "Tersimpan (tidak ditampilkan)" : "—"],
                      ["Bukti", <span key="ev" className="font-mono break-all">{v.evidenceRef ?? "—"}</span>],
                    ]}
                  />
                  {shown.length > 0 && (
                    <p role="status" className="rounded-lg bg-warning-soft px-3.5 py-2.5 text-xs text-warning">
                      <strong>Data pribadi sedang diungkap</strong> sampai <time dateTime={shown[0]!.expiresAt.toISOString()}>{tanggal(shown[0]!.expiresAt)}</time>. Setiap pembacaan tercatat.
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {NEXT[v.status] && (
                      <SidePanel name={`putusan-${v.id}`} title={`Keputusan versi ${v.version}`} description="Tercatat di audit; toko tidak berubah." triggerVariant="outline" triggerSize="sm" trigger="Putuskan">
                        <form className={panelFormClass} aria-label={`Keputusan versi ${v.version}`}>
                          <PanelBody>
                            <CsrfField />
                            <div className="grid gap-1.5">
                              <Label htmlFor={`alasan-${v.id}`}>Alasan keputusan</Label>
                              <Input id={`alasan-${v.id}`} name="reason" required minLength={5} maxLength={500} />
                            </div>
                          </PanelBody>
                          <PanelFooter>
                            {NEXT[v.status]!.map(([to, label]) => (
                              <SubmitButton key={to} formAction={reviewVerificationAction.bind(null, storeId, v.id, to as "verified")} variant={to === "verified" ? "default" : "outline"} pendingText="Menyimpan…">
                                {label}
                              </SubmitButton>
                            ))}
                          </PanelFooter>
                        </form>
                      </SidePanel>
                    )}
                    {canReveal && (v.maskedName || v.maskedEmail || v.maskedPhone) && (openCases.length > 0 ? (
                      <SidePanel name={`ungkap-${v.id}`} title={`Ungkap satu kolom, versi ${v.version}`} description="Nilai tampil 5 menit dan pengungkapannya tercatat." triggerVariant="outline" triggerSize="sm" trigger="Ungkap satu kolom">
                        <form action={revealVerificationAction.bind(null, storeId, v.id)} className={panelFormClass} aria-label={`Ungkap versi ${v.version}`}>
                          <PanelBody>
                            <CsrfField />
                            <div className="grid gap-1.5">
                              <Label htmlFor={`kolom-${v.id}`}>Kolom</Label>
                              <NativeSelect id={`kolom-${v.id}`} name="field">
                                {(Object.keys(FIELD_LABEL) as (keyof typeof FIELD_LABEL)[]).map((k) => <option key={k} value={k}>{FIELD_LABEL[k]}</option>)}
                              </NativeSelect>
                            </div>
                            <div className="grid gap-1.5">
                              <Label htmlFor={`kasus-${v.id}`}>Kasus terbuka</Label>
                              <NativeSelect id={`kasus-${v.id}`} name="caseRef" required>{openCases.map((c) => <option key={c.id} value={c.caseNumber!}>{c.caseNumber} · {c.title}</option>)}</NativeSelect>
                            </div>
                            <div className="grid gap-1.5">
                              <Label htmlFor={`tujuan-${v.id}`}>Alasan (tujuan: tinjauan verifikasi)</Label>
                              <Input id={`tujuan-${v.id}`} name="reason" required minLength={5} maxLength={500} />
                            </div>
                          </PanelBody>
                          <PanelFooter><SubmitButton pendingText="Mengungkap…">Ungkap</SubmitButton></PanelFooter>
                        </form>
                      </SidePanel>
                    ) : (
                      <span className="text-sm text-muted-foreground">{cases === undefined ? "Mengungkap data butuh izin membaca kasus." : "Buka kasus dulu untuk mengungkap data."}</span>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </ConsoleSection>
    </section>
  );
}
