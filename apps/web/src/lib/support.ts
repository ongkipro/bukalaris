import "server-only";
import { supportContact } from "@bukalaris/db";

/** C03: the ways to reach the platform that this deployment has set (`SUPPORT_WHATSAPP`, `SUPPORT_EMAIL`); empty when none is. Prefilled: the store name, and `about` when the page knows what the message is for. */
export function supportLinks(storeName?: string, about?: string): { href: string; label: string }[] {
  const { whatsapp, email } = supportContact();
  const store = storeName && encodeURIComponent(`Toko ${storeName}${about ? `: ${about}` : ""}`);
  return [
    ...(whatsapp ? [{ href: `https://wa.me/${whatsapp}${store ? `?text=${store}` : ""}`, label: "WhatsApp Bukalaris" }] : []),
    ...(email ? [{ href: `mailto:${email}${store ? `?subject=${store}` : ""}`, label: email }] : []),
  ];
}
