"use client";

import { Panel } from "@/components/console-section";
import { EmptyState } from "@/components/empty-state";
import { StatusBadge } from "@/components/status-badge";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { affiliateAccountStatusLabel, affiliateAccountStatusTone } from "@/lib/affiliate";
import { CsrfField } from "@/lib/auth-csrf-form";
import { SearchIcon } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { searchAccountsAction, type SearchState } from "./actions";

const INITIAL: SearchState = { result: null, problem: null, searched: false };

/** The search box and its masked results. The query goes out as a POST body and is never kept in a URL or echoed back. */
export function SearchForm() {
  const [state, action] = useActionState(searchAccountsAction, INITIAL);
  const { result, problem, byPhone } = state;
  return (
    <>
      <Panel>
        <form action={action} role="search" className="grid max-w-3xl gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <CsrfField />
          <div className="grid gap-1.5">
            <Label htmlFor="q">Email, nomor ponsel atau ID akun</Label>
            <Input id="q" name="q" type="search" minLength={3} maxLength={254} required autoComplete="off" spellCheck={false} aria-describedby="q-help" />
            <p id="q-help" className="text-xs text-muted-foreground">Nomor ponsel dicocokkan dengan WhatsApp toko dan data afiliator.</p>
          </div>
          <SubmitButton pendingText="Mencari…" className="max-sm:h-11">
            <SearchIcon data-icon="inline-start" aria-hidden />Cari
          </SubmitButton>
        </form>
      </Panel>
      {problem && <p role="alert" className="rounded-lg bg-danger-soft px-3.5 py-2.5 text-sm text-destructive">{problem}</p>}
      {result && (
        <div className="grid gap-4">
          <p className="text-sm text-muted-foreground" data-testid="buyer-note">
            {result.buyerResults === "needs_case_and_purpose" ? "Hanya akun seller dan afiliasi. Mencari pembeli butuh kasus terbuka dan tujuan." : "Akun pembeli belum tersedia."}
          </p>
          {result.hits.length === 0 ? (
            byPhone ? <EmptyState filtered title="Nomor ini tidak dipakai toko atau afiliator mana pun">Coba emailnya.</EmptyState> : <EmptyState filtered title="Tidak ada akun yang cocok">Akun staf tidak muncul di sini.</EmptyState>
          ) : (
            <Panel>
              <ul className="divide-y text-sm" aria-label="Hasil pencarian">
                {result.hits.map((h) => (
                  <li key={`${h.kind}-${h.id}`} className="relative grid gap-2 py-3 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-center sm:gap-4">
                    <Badge variant="outline" className="w-fit">{h.kind === "affiliate" ? "Afiliasi" : "Seller"}</Badge>
                    <span className="flex min-w-0 flex-wrap items-center gap-2 break-words" data-testid="hit">
                      <span><span className="font-medium">{h.maskedName}</span> <span className="text-muted-foreground">· {h.maskedEmail} · {h.memberships} toko</span></span>
                      <StatusBadge label={affiliateAccountStatusLabel[h.status] ?? h.status} tone={affiliateAccountStatusTone[h.status] ?? "outline"} />
                    </span>
                    <Link href={h.kind === "affiliate" ? `/admin/affiliates/${h.id}` : `/admin/accounts/${h.kind}/${h.id}`} className="inline-flex min-h-6 w-fit items-center font-medium underline underline-offset-4 after:absolute after:inset-0">
                      Buka rekam
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
    </>
  );
}
