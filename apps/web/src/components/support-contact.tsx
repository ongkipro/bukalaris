import { supportLinks } from "@/lib/support";
import { cn } from "cn";

/** The platform's own contact, beside a text that sends the seller there. Nothing at all while the deployment has none. */
export function SupportContact({ storeName, about, className }: { storeName?: string; about?: string; className?: string }) {
  const links = supportLinks(storeName, about);
  if (!links.length) return null;
  return (
    <span data-testid="support-contact" className={cn("flex flex-wrap gap-x-5 gap-y-1", className)}>
      {links.map((l) => (
        <a key={l.href} href={l.href} {...(l.href.startsWith("https:") && { target: "_blank", rel: "noopener" })} className="inline-flex min-h-8 items-center text-sm font-medium break-all text-foreground underline underline-offset-4">{l.label}</a>
      ))}
    </span>
  );
}
