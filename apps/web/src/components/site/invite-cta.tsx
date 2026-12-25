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
    <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-8 sm:pb-20">
      <div className="rounded-xl bg-white p-6 shadow-xs sm:p-10">
        <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid gap-2">
            <h2 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">{title}</h2>
            <p className="max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground">{body}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={SITE.contact.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ size: "lg" }), "min-h-11 px-5 text-sm font-semibold whitespace-normal text-center")}
            >
              <ChatIcon className="size-4" />
              Chat WhatsApp
            </a>
            {showHowLink ? (
              <Link
                href="/cara-mulai"
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11 px-5 text-sm font-semibold whitespace-normal text-center")}
              >
                Lihat cara mulai
                <ArrowRightIcon className="size-4" />
              </Link>
            ) : (
              <a
                href={SITE.contact.emailHref}
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "min-h-11 px-5 text-sm font-semibold whitespace-normal text-center")}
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
