"use client";

import { LoaderCircleIcon, MapPinIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { searchAreas } from "./actions";
import { Field } from "./field";
import { AREA_FORM } from "./forms";

type Area = { id: string; label: string };
const DEBOUNCE_MS = 500;

/**
 * Destination of the parcel. While the buyer types, the areas come from the server; choosing one loads the page again in place with that area's
 * couriers (`?q=…&area=…`), so what is typed in the other fields stays. The server always looks the chosen area up again by the same keyword.
 */
export function AreaPicker({ store, here, q, area, results, error }: { store: string; here: string; q: string; area: Area | null; results: Area[]; error?: string }) {
  const router = useRouter();
  const [found, setFound] = useState<{ q: string; areas: Area[]; error?: string } | null>(q && !area ? { q, areas: results, error } : null);
  const [searching, search] = useTransition();
  const [opening, open] = useTransition();
  const known = useRef(new Map<string, Area[]>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef("");
  const chosen = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const before = useRef(area?.id);

  // Focus follows the step: to the chosen area, or back to the search after "Ubah".
  useEffect(() => {
    if (before.current === area?.id) return;
    before.current = area?.id;
    if (area) chosen.current?.focus();
    else input.current?.focus();
  }, [area]);

  const run = useCallback((raw: string) => {
    clearTimeout(timer.current);
    const keyword = raw.trim();
    latest.current = keyword;
    if (keyword.length < 3) return setFound(null);
    const seen = known.current.get(keyword.toLowerCase());
    if (seen) return setFound({ q: keyword, areas: seen });
    search(async () => {
      const r = await searchAreas(store, keyword);
      if (latest.current !== keyword) return; // the buyer typed on
      if ("error" in r) return setFound({ q: keyword, areas: [], error: r.error });
      known.current.set(keyword.toLowerCase(), r.areas);
      setFound({ q: keyword, areas: r.areas });
    });
  }, [store]);

  useEffect(() => {
    const form = document.getElementById(AREA_FORM);
    const submit = (e: Event) => {
      e.preventDefault();
      run(input.current?.value ?? "");
    };
    form?.addEventListener("submit", submit);
    return () => {
      form?.removeEventListener("submit", submit);
      clearTimeout(timer.current);
    };
  }, [run]);

  const go = (href: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    open(() => router.replace(href, { scroll: false }));
  };

  if (area) {
    const back = `${here}&q=${encodeURIComponent(q)}`;
    return (
      <div ref={chosen} tabIndex={-1} className="flex items-start gap-3 rounded-lg bg-accent p-3.5 text-sm outline-none" data-testid="destination-area">
        <MapPinIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 break-words">
          <span className="block text-xs font-medium text-primary">Kirim ke</span>
          <span className="font-medium">{area.label}</span>
        </p>
        <a href={back} onClick={go(back)} className="inline-flex min-h-6 shrink-0 items-center font-medium text-primary underline-offset-4 hover:underline">{opening ? "Membuka…" : "Ubah"}</a>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <Field
        ref={input}
        id="q"
        name="q"
        form={AREA_FORM}
        label="Cari kelurahan atau kecamatan"
        type="search"
        defaultValue={q}
        minLength={3}
        required
        autoComplete="off"
        className="[&_input::-webkit-search-cancel-button]:hidden"
        onChange={(e) => {
          const value = e.currentTarget.value;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => run(value), DEBOUNCE_MS);
        }}
        hint="Ketik minimal 3 huruf, lalu pilih dari daftar untuk melihat ongkir."
        end={
          <button type="submit" form={AREA_FORM} aria-label="Cari area" className="absolute top-0.5 right-0.5 inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-primary">
            {searching ? <LoaderCircleIcon aria-hidden className="size-5 motion-safe:animate-spin" /> : <SearchIcon aria-hidden className="size-5" />}
          </button>
        }
      />
      <div aria-live="polite">
        {opening ? (
          <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground"><LoaderCircleIcon aria-hidden className="size-4 motion-safe:animate-spin" />Menghitung ongkir…</p>
        ) : found?.error ? (
          <p role="alert" className="text-sm text-destructive">{found.error}</p>
        ) : found && found.areas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Area tidak ditemukan. Coba ketik nama kecamatan atau kota.</p>
        ) : null}
        {!opening && found && found.areas.length > 0 && (
          <ul aria-label="Hasil pencarian area" className="max-h-64 divide-y overflow-y-auto rounded-lg border">
            {found.areas.map((a) => {
              const href = `${here}&q=${encodeURIComponent(found.q)}&area=${encodeURIComponent(a.id)}`;
              return (
                <li key={a.id}>
                  <a href={href} onClick={go(href)} aria-label={`Pilih ${a.label}`} className="flex min-h-11 items-center px-3.5 py-2.5 text-sm break-words -outline-offset-2! hover:bg-accent">{a.label}</a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
