import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import Link from "next/link";
import { ArrowRightIcon, ChatIcon, MailIcon } from "./icons";
import { PLAN_TRIAL_DAYS } from "./plan";
import { SITE } from "./site-config";

export function InviteCta({
  title = "Siap membuka toko online sendiri?",
  body = `Pendaftaran toko dibuka lewat undangan terlebih dahulu. Hubungi kami lewat WhatsApp atau email untuk mencoba Bukalaris selama ${PLAN_TRIAL_DAYS} hari.`,
  showHowLink = false,
}: {
  title?: string;
  body?: string;
  showHowLink?: boolean;
}) {
  return (
    <section className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-8 sm:pb-16">
      <div className="rounded-2xl bg-white p-5 shadow-xs sm:p-8">
        <div className="grid items-center gap-5 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid gap-1.5">
            <h2 className="text-xl font-bold tracking-tight text-balance sm:text-2xl">{title}</h2>
            <p className="max-w-2xl text-sm leading-relaxed text-pretty text-muted-foreground sm:text-base">{body}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <a
              href={SITE.contact.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ size: "lg" }),
                "site-icon-host min-h-11 px-5 text-center text-sm font-semibold whitespace-normal",
              )}
            >
              <ChatIcon className="size-4" />
              Chat WhatsApp
            </a>
            {showHowLink ? (
              <Link
                href="/cara-mulai"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "site-icon-host min-h-11 px-5 text-center text-sm font-semibold whitespace-normal",
                )}
              >
                Lihat cara mulai
                <ArrowRightIcon className="size-4" />
              </Link>
            ) : (
              <a
                href={SITE.contact.emailHref}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "site-icon-host min-h-11 px-5 text-center text-sm font-semibold whitespace-normal",
                )}
              >
                <MailIcon className="size-4" />
                Kirim email
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
