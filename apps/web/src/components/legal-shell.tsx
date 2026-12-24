import { cn } from "cn";
import Link from "next/link";
import type { ReactNode } from "react";

export type LegalTocItem = {
  id: string;
  label: string;
};

export const LEGAL_EFFECTIVE_DATE = "25 Desember 2026";
export const LEGAL_VERSION = "1.0";

const LEGAL_NAV = [
  { href: "/syarat-ketentuan", label: "Syarat & Ketentuan" },
  { href: "/kebijakan-privasi", label: "Kebijakan Privasi" },
  { href: "/syarat-afiliasi", label: "Syarat Afiliasi" },
] as const;

type LegalPageProps = {
  currentPath: (typeof LEGAL_NAV)[number]["href"];
  title: string;
  summary: string;
  toc: readonly LegalTocItem[];
  version?: string;
  effectiveDate?: string;
  children: ReactNode;
};

/**
 * Shared frame for the public Bukalaris legal pages (WEB-20, WEB-21, WEB-22).
 * Uses `.brand-ui` tokens from `globals.css`, one white panel level on `--canvas`,
 * readable ~65 ch measure, anchor table of contents, and zero inline styles (CSP).
 */
export function LegalPage({
  currentPath,
  title,
  summary,
  toc,
  version = LEGAL_VERSION,
  effectiveDate = LEGAL_EFFECTIVE_DATE,
  children,
}: LegalPageProps) {
  return (
    <div className="brand-ui flex flex-1 flex-col overflow-x-clip bg-canvas text-foreground">
      <a
        href="#isi-dokumen"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:min-h-10 focus:items-center focus:rounded-lg focus:bg-card focus:px-4 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md"
      >
        Langsung ke isi dokumen
      </a>

      <header className="bg-(--shell) px-4 py-4 text-white sm:px-8">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <Link
            href="/"
            className="inline-flex min-h-9 items-center text-xl leading-none font-bold tracking-tight text-white underline-offset-4 hover:underline"
          >
            Bukalaris
          </Link>
          <nav aria-label="Dokumen legal" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {LEGAL_NAV.map((item) => {
              const active = item.href === currentPath;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-8 items-center rounded-md px-2 py-1 transition-colors",
                    active
                      ? "bg-white/15 font-semibold text-white"
                      : "text-(--shell-muted) hover:bg-white/10 hover:text-white",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8 sm:py-12">
        <div className="max-w-3xl space-y-3">
          <p className="text-xs font-medium text-muted-foreground">Bukalaris · Dokumen Legal</p>
          <h1 className="text-2xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">{title}</h1>
          <p className="max-w-[65ch] text-base leading-relaxed text-pretty text-muted-foreground">{summary}</p>
          <dl className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-sm text-muted-foreground">
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className="font-medium text-foreground">Berlaku sejak:</dt>
              <dd>{effectiveDate}</dd>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className="font-medium text-foreground">Versi:</dt>
              <dd className="tabular-nums">{version}</dd>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className="font-medium text-foreground">Pengelola:</dt>
              <dd>TEMAN (CV Teknologi Memakmurkan Negeri)</dd>
            </div>
          </dl>
        </div>

        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
          <aside className="rounded-[11px] bg-card p-5 lg:sticky lg:top-6">
            <nav aria-label="Daftar isi">
              <p className="text-sm font-semibold text-foreground">Daftar isi</p>
              <ol className="mt-3 space-y-1 text-sm">
                {toc.map((item, idx) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="flex min-h-8 items-start gap-2 rounded-md px-2 py-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                    >
                      <span className="shrink-0 tabular-nums text-xs leading-5 text-muted-foreground">{idx + 1}.</span>
                      <span className="min-w-0 leading-5 [overflow-wrap:anywhere]">{item.label}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </aside>

          <article
            id="isi-dokumen"
            tabIndex={-1}
            className="min-w-0 rounded-[11px] bg-card px-5 py-7 sm:px-10 sm:py-10"
          >
            <div className="mx-auto max-w-[65ch] space-y-9 text-[15px] leading-7 text-foreground">
              {children}

              <section id="kontak" className="scroll-mt-8 space-y-3 border-t border-border pt-8">
                <h2 className="text-lg leading-snug font-semibold text-foreground sm:text-xl">Hubungi kami</h2>
                <p>
                  Jika Anda memiliki pertanyaan, keberatan, laporan pelanggaran, atau permintaan terkait data pribadi, hubungi pengelola Bukalaris:
                </p>
                <dl className="divide-y divide-border border-y border-border text-sm">
                  <div className="grid gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
                    <dt className="font-medium text-muted-foreground">Pengelola</dt>
                    <dd className="text-foreground">
                      TEMAN (<a href="https://teman.asia" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-4">teman.asia</a>) — CV Teknologi Memakmurkan Negeri
                    </dd>
                  </div>
                  <div className="grid gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
                    <dt className="font-medium text-muted-foreground">Domisili</dt>
                    <dd className="text-foreground">Kota Malang, Jawa Timur, Indonesia</dd>
                  </div>
                  <div className="grid gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
                    <dt className="font-medium text-muted-foreground">Email</dt>
                    <dd>
                      <a
                        href="mailto:agent@teman.asia"
                        className="inline-flex min-h-6 items-center font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere]"
                      >
                        agent@teman.asia
                      </a>
                    </dd>
                  </div>
                  <div className="grid gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
                    <dt className="font-medium text-muted-foreground">WhatsApp</dt>
                    <dd>
                      <a
                        href="https://wa.me/6282136093430"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-6 items-center font-medium text-primary underline underline-offset-4 tabular-nums"
                      >
                        0821-3609-3430
                      </a>
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          </article>
        </div>
      </main>

      <footer className="border-t border-border px-4 py-8 sm:px-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>bukalaris.com | Buka toko langsung laris — TEMAN (CV Teknologi Memakmurkan Negeri)</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {LEGAL_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex min-h-7 items-center text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}

export function LegalSection({
  id,
  heading,
  children,
}: {
  id: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-8 space-y-3 border-t border-border pt-8 first:border-t-0 first:pt-0">
      <h2 className="text-lg leading-snug font-semibold text-foreground sm:text-xl">{heading}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function LegalList({ items }: { items: readonly ReactNode[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5 marker:text-muted-foreground">
      {items.map((item, idx) => (
        <li key={idx} className="pl-0.5">
          {item}
        </li>
      ))}
    </ul>
  );
}

export function LegalRows({ rows }: { rows: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-border border-y border-border text-sm leading-6">
      {rows.map((row) => (
        <div key={row.label} className="grid gap-1 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
          <dt className="font-medium text-foreground">{row.label}</dt>
          <dd className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
