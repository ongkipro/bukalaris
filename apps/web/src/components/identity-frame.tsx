import { LegalLinks } from "@/components/site/legal-links";
import { SITE } from "@/components/site/site-config";
import { cn } from "cn";
import type { ReactNode } from "react";

/**
 * One Bukalaris auth frame for login, account recovery, invitations, account security, support recovery (AU-01..AU-06, D-57) and the
 * affiliate sign-in and sign-up pages: the page's content on white, whose first element is its `<h1>`, and the brand panel beside it from
 * `lg`. On smaller screens the panel is a band with the wordmark only. `.brand-ui` switches on the platform tokens.
 * The panel holds nothing focusable, so showing it on the right does not change the focus order.
 */
export function IdentityFrame({ stepsTitle, steps, children }: { stepsTitle?: string; /** Without steps the brand stays the band on top at every width. */ steps?: readonly { title: string; text: string }[]; children: ReactNode }) {
  return (
    <div className={cn("brand-ui flex flex-1 flex-col bg-background text-foreground", steps && "lg:flex-row")}>
      <header className={cn("bg-primary px-4 py-4 text-primary-foreground", steps && "lg:order-last lg:w-1/2 lg:px-14 lg:py-0")}>
        <div className={cn("mx-auto w-full max-w-md", steps && "lg:sticky lg:top-0 lg:flex lg:min-h-dvh lg:flex-col lg:py-12")}>
          <p className="text-xl leading-none font-bold tracking-[-0.02em] lg:text-2xl">Bukalaris</p>
          {steps && <div className="hidden lg:my-auto lg:block lg:py-10">
            <p id="identity-steps" className="text-2xl leading-tight font-semibold tracking-[-0.02em]">{stepsTitle}</p>
            <ol aria-labelledby="identity-steps" className="mt-8">
              {steps.map((step, i) => (
                <li
                  key={step.title}
                  className="relative flex gap-4 pb-8 last:pb-0 not-last:before:absolute not-last:before:top-8 not-last:before:bottom-0 not-last:before:left-4 not-last:before:w-px not-last:before:bg-primary-foreground/50"
                >
                  <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-foreground text-sm font-semibold text-primary tabular-nums">
                    {i + 1}
                  </span>
                  <div className="pt-1">
                    <p className="font-semibold">{step.title}</p>
                    <p className="mt-1 text-sm">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>}
        </div>
      </header>
      <div className="flex min-w-0 flex-1 flex-col px-4">
        <main className="flex flex-1 items-start justify-center py-8 lg:items-center lg:py-12">
          <div className="grid w-full max-w-md grid-cols-1 gap-5 text-sm break-words">{children}</div>
        </main>
        <footer className="pb-8">
          <div className="mx-auto w-full max-w-md text-sm text-muted-foreground">
            <p>bukalaris.com | Buka toko langsung laris</p>
            <p>Dikelola {SITE.company.brand} ({SITE.company.legalName})</p>
            <LegalLinks />
          </div>
        </footer>
      </div>
    </div>
  );
}
