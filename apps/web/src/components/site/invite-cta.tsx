import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import Link from "next/link";
import { ArrowRightIcon, ChatIcon } from "./icons";
import { PLAN_TRIAL_DAYS } from "./plan";
import { SITE } from "./site-config";

/** Unified dark brand closing band with the single scalloped awning transition into SiteFooter. */
export function InviteCta({
  title = "Siap membuka toko online sendiri?",
  body = `Pendaftaran toko dibuka lewat undangan terlebih dahulu. Hubungi kami lewat WhatsApp untuk mencoba Bukalaris selama ${PLAN_TRIAL_DAYS} hari.`,
  secondaryHref = "/cara-mulai",
  secondaryLabel = "Lihat cara mulai",
  showHowLink = false,
}: {
  title?: string;
  body?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  showHowLink?: boolean;
}) {
  const linkHref = showHowLink ? "/cara-mulai" : secondaryHref;
  const linkLabel = showHowLink ? "Lihat cara mulai" : secondaryLabel;

  return (
    <section id="undangan" aria-labelledby="invite-cta-heading" className="w-full bg-(--site-deep) text-white">
      <div aria-hidden="true" className="home-closing-awning" />
      <div className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="grid gap-2">
          <h2
            id="invite-cta-heading"
            className="text-2xl font-bold tracking-[-0.02em] text-balance sm:text-3xl"
          >
            {title}
          </h2>
          <p className="max-w-2xl text-base leading-relaxed text-pretty text-(--shell-muted)">
            {body}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={SITE.contact.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              buttonVariants({ size: "lg" }),
              "site-icon-host min-h-11 bg-white px-5 text-center text-sm font-semibold whitespace-normal text-(--site-deep) hover:bg-(--accent) sm:text-base",
            )}
          >
            <ChatIcon className="size-4" />
            Chat WhatsApp
          </a>
          <Link
            href={linkHref}
            className="site-icon-host inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/25 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            {linkLabel}
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
