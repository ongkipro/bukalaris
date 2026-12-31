"use client";

import { cn } from "cn";
import { ChevronDownIcon, LoaderCircleIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { searchAreas } from "./actions";
import { Field } from "./field";
import { AREA_FORM } from "./forms";

type Area = { id: string; kelurahan: string; kecamatan: string; city: string; province: string; zip: string };
type Choice = { href: string; name: string; detail: string };
const DEBOUNCE_MS = 500;

/** The provider writes names in capitals; the buyer reads them as names. */
const nice = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(/.-])\p{L}/gu, (c) => c.toUpperCase()).replace(/^(Dki|Di) /, (c) => c.toUpperCase()) : s);
const districtName = (a: Area) => [a.kecamatan, a.city].filter(Boolean).map(nice).join(", ");

/** One row per kecamatan. A keyword that names one kelurahan or postal code in it, and not the kecamatan, leads straight to that kelurahan. */
function choices(found: Area[], q: string, here: string): Choice[] {
  const words = q.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const groups = new Map<string, Area[]>();
  for (const a of found) {
    const key = `${a.kecamatan}|${a.city}|${a.province}`;
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  return [...groups.values()].map((areas) => {
    const a = areas[0]!;
    const region = `${a.kecamatan} ${a.city} ${a.province}`.toLowerCase();
    const exact = areas.length === 1 && a.kelurahan !== a.kecamatan && !words.every((w) => region.includes(w));
    const href = `${here}&q=${encodeURIComponent(q)}&kec=${encodeURIComponent(a.id)}`;
    const place = [a.city, a.province].filter(Boolean).map(nice).join(", ");
    return exact
      ? { href: `${href}&area=${encodeURIComponent(a.id)}`, name: `${nice(a.kelurahan)}, ${nice(a.kecamatan)}`, detail: `${place} ${a.zip}`.trim() }
      : { href, name: nice(a.kecamatan), detail: place };
  });
}

/**
 * Destination of the parcel in three fields: the kecamatan is searched while the buyer types, its kelurahan are picked from a list, and the postal
 * code follows. Each choice loads the page again in place (`?q=…&kec=…&area=…`), so what is typed in the other fields stays. The server always
 * looks both up again by the same keyword. Without JavaScript the same links, list and form work.
 */
export function AreaPicker({ store, here, q, kec, area, villages, results, error, cap }: { store: string; here: string; q: string; kec: string | null; area: string | null; villages: Area[]; results: Area[]; error?: string; /** A search this long was cut off by the provider. */ cap: number }) {
  const router = useRouter();
  const [found, setFound] = useState<{ q: string; areas: Area[]; error?: string } | null>(q && !kec ? { q, areas: results, error } : null);
  const [searching, search] = useTransition();
  const [opening, open] = useTransition();
  const [, drop] = useTransition();
  const [picked, setPicked] = useState<string | null>(null);
  const known = useRef(new Map<string, Area[]>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef("");
  const input = useRef<HTMLInputElement>(null);
  const village = useRef<HTMLSelectElement>(null);
  const before = useRef(kec);
  const district = villages[0] ? districtName(villages[0]) : "";
  const current = villages.find((a) => a.id === (opening && picked ? picked : area));

  // A chosen kecamatan fills its field and hands the focus to the next one.
  useEffect(() => {
    if (before.current === kec) return;
    before.current = kec;
    if (!kec) return;
    if (input.current) input.current.value = district;
    village.current?.focus();
  }, [kec, district]);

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
      input.current?.focus();
      run(input.current?.value ?? "");
    };
    form?.addEventListener("submit", submit);
    return () => {
      form?.removeEventListener("submit", submit);
      clearTimeout(timer.current);
    };
  }, [run]);

  const go = (href: string) =>
    open(() => {
      latest.current = "";
      setFound(null);
      router.replace(href, { scroll: false });
    });
  const typed = (value: string) => {
    clearTimeout(timer.current);
    // Another kecamatan is being typed: the order must not go to the one chosen before.
    if (kec) drop(() => router.replace(here, { scroll: false }));
    timer.current = setTimeout(() => run(value), DEBOUNCE_MS);
  };
  const list = found ? choices(found.areas, found.q, here) : [];
  const twice = (a: Area) => villages.some((b) => b.id !== a.id && b.kelurahan === a.kelurahan);

  return (
    <div className="grid gap-3.5" data-testid={area ? "destination-area" : undefined}>
      <div>
        <Field
          ref={input}
          id="q"
          name="q"
          form={AREA_FORM}
          label="Kecamatan tujuan"
          type="search"
          defaultValue={district || q}
          minLength={3}
          required
          autoComplete="off"
          className="[&_input::-webkit-search-cancel-button]:hidden"
          onChange={(e) => typed(e.currentTarget.value)}
          end={
            <button type="submit" form={AREA_FORM} formNoValidate={Boolean(kec)} aria-label="Cari kecamatan" className="absolute top-0.5 right-0.5 inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-primary">
              {searching ? <LoaderCircleIcon aria-hidden className="size-5 motion-safe:animate-spin" /> : <SearchIcon aria-hidden className="size-5" />}
            </button>
          }
        />
        <div aria-live="polite" className="*:mt-2">
          {opening ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircleIcon aria-hidden className="size-4 motion-safe:animate-spin" />Memuat…</p>
          ) : found?.error ? (
            <p role="alert" className="text-sm text-destructive">{found.error}</p>
          ) : found && list.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tidak ditemukan. Coba nama kecamatan, kelurahan, atau kode pos.</p>
          ) : null}
          {!opening && found && found.areas.length >= cap && <p className="text-sm text-muted-foreground">Hasilnya banyak. Tambahkan nama kota atau kelurahan agar lebih tepat.</p>}
          {!opening && list.length > 0 && (
            <ul aria-label="Hasil pencarian kecamatan" className="max-h-64 divide-y overflow-y-auto rounded-lg border">
              {list.map((c) => (
                <li key={c.href}>
                  <a
                    href={c.href}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                      e.preventDefault();
                      go(c.href);
                    }}
                    aria-label={`Pilih ${c.name}, ${c.detail}`}
                    className="block px-3.5 py-2.5 text-sm break-words -outline-offset-2! hover:bg-accent"
                  >
                    <span className="block font-medium">{c.name}</span>
                    <span className="block text-xs text-muted-foreground">{c.detail}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="grid gap-3.5 @md:grid-cols-2">
        <div className="min-w-0">
          <div className="relative">
            <select
              ref={village}
              id="kelurahan"
              name="area"
              form={AREA_FORM}
              required
              disabled={!kec}
              value={current?.id ?? ""}
              onChange={(e) => {
                const id = e.currentTarget.value;
                if (!id || !kec) return;
                setPicked(id);
                go(`${here}&q=${encodeURIComponent(q)}&kec=${encodeURIComponent(kec)}&area=${encodeURIComponent(id)}`);
              }}
              className={cn("block h-12 w-full appearance-none truncate rounded-lg border border-input bg-background pt-5 pr-10 pb-1.5 pl-3 text-base leading-5 outline-none focus:border-ring focus:ring-1 focus:ring-ring focus-visible:outline-none! focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100", !current && "text-muted-foreground")}
            >
              <option value="" disabled={Boolean(area)}>{kec ? "Pilih kelurahan" : "Pilih kecamatan dulu"}</option>
              {villages.map((a) => <option key={a.id} value={a.id}>{nice(a.kelurahan)}{twice(a) && a.zip && ` · ${a.zip}`}</option>)}
            </select>
            <label htmlFor="kelurahan" className="pointer-events-none absolute top-0.5 left-3 text-xs leading-6 text-muted-foreground after:text-destructive after:content-['_*'/'']">Kelurahan / desa</label>
            <ChevronDownIcon aria-hidden className="pointer-events-none absolute top-4 right-3.5 size-4 text-muted-foreground" />
          </div>
          {kec && (
            <noscript>
              <button type="submit" form={AREA_FORM} className="mt-2 min-h-11 text-sm font-medium text-primary underline">Pakai kelurahan ini</button>
            </noscript>
          )}
        </div>
        {/* It follows the kelurahan: shown for the buyer to check, never typed or sent. */}
        <Field key={current?.id ?? "none"} id="kodepos" label="Kode pos" readOnly tabIndex={-1} defaultValue={current?.zip ?? ""} className={cn(!current?.zip && "[&_input]:bg-muted")} />
      </div>
      {kec && <input type="hidden" name="kec" form={AREA_FORM} value={kec} />}
    </div>
  );
}
