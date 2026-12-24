import "server-only";
import { supportContact } from "@bukalaris/db";

/** C03: the ways to reach the platform that this deployment has set (`SUPPORT_WHATSAPP`, `SUPPORT_EMAIL`); empty when none is. Only the store name is prefilled. */
export function supportLinks(storeName?: string): { href: string; label: string }[] {
  const { whatsapp, email } = supportContact();
  const store = storeName && encodeURIComponent(`Toko ${storeName}`);
  return [
    ...(whatsapp ? [{ href: `https://wa.me/${whatsapp}${store ? `?text=${store}` : ""}`, label: "WhatsApp Bukalaris" }] : []),
    ...(email ? [{ href: `mailto:${email}${store ? `?subject=${store}` : ""}`, label: email }] : []),
  ];
}
