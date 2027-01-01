import Link from "next/link";
import type { ReactNode } from "react";

export type Crumb = { label: string; href?: string };

/** Slim, lightweight header for secondary public pages on a clean white canvas. */
export function SitePageHeader({
  crumbs,
  title,
  lead,
  children,
  aside,
}: {
  crumbs: readonly Crumb[];
  title: string;
  lead: string;
  children?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="w-full bg-white">
      <div
        className={
          aside
            ? "mx-auto grid w-full max-w-6xl items-center gap-6 px-4 pt-6 pb-8 sm:px-8 sm:pt-8 sm:pb-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)] lg:gap-10"
            : "mx-auto grid w-full max-w-6xl gap-4 px-4 pt-6 pb-8 sm:px-8 sm:pt-8 sm:pb-10"
        }
      >
        <div className="grid min-w-0 gap-3.5">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <Link href="/" className="inline-flex min-h-8 items-center hover:text-primary">
              Beranda
            </Link>
            {crumbs.map((crumb) => (
              <span key={crumb.label} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true">/</span>
                {crumb.href ? (
                  <Link href={crumb.href} className="inline-flex min-h-8 items-center hover:text-primary">
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="font-medium text-foreground">{crumb.label}</span>
                )}
              </span>
            ))}
          </nav>

          <h1 className="text-[clamp(1.875rem,3.4vw,2.75rem)] leading-[1.1] font-bold tracking-[-0.02em] text-balance text-slate-900">
            {title}
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            {lead}
          </p>

          {children}
        </div>

        {aside && <div className="min-w-0">{aside}</div>}
      </div>
    </section>
  );
}
