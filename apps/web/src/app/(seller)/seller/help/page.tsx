import { ConsoleSection, SectionNav } from "@/components/console-section";
import { HashTarget } from "@/components/hash-target";
import { PageHeader } from "@/components/page-header";
import { SupportContact } from "@/components/support-contact";
import { sellerScope } from "@/lib/context";
import { supportLinks } from "@/lib/support";
import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { helpTopics } from "./topics";

export const metadata = { title: "Bantuan — Bukalaris" };

export default async function HelpPage() {
  const scope = await sellerScope();
  const topics = helpTopics(scope);
  const hasSupport = supportLinks().length > 0;
  return (
    <section className="grid max-w-4xl gap-6">
      <PageHeader title="Bantuan" />
      <SectionNav items={[...(hasSupport ? [["kontak", "Hubungi Bukalaris"] as const] : []), ...topics.map((t) => [t.id, t.title] as const)]} />
      {hasSupport && (
        <ConsoleSection id="kontak" title="Hubungi Bukalaris" split>
          <SupportContact storeName={scope.storeName} />
        </ConsoleSection>
      )}
      {topics.map((t) => (
        <ConsoleSection key={t.id} id={t.id} title={t.title} split>
          <ul className="-mt-2 divide-y">
            {t.answers.map((a) => (
              <li key={a.q}>
                <details id={a.id} className="group scroll-mt-24">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium hover:text-primary [&::-webkit-details-marker]:hidden">
                    {a.q}
                    <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="grid max-w-prose gap-2 pb-4 text-sm text-muted-foreground">
                    <p>{a.a}</p>
                    <Link href={a.href} className="inline-flex min-h-6 items-center justify-self-start font-medium text-foreground underline underline-offset-4 max-sm:min-h-11">{a.go}</Link>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </ConsoleSection>
      ))}
      <HashTarget />
    </section>
  );
}
