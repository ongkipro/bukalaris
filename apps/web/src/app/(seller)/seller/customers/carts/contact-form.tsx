"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

/** Opens WhatsApp in a tab of its own (`whatsapp/route.ts`), also without JavaScript; the list is read again when the seller comes back to it. */
export function ContactForm(props: ComponentProps<"form">) {
  const router = useRouter();
  const refreshOnReturn = () => {
    const seen = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", seen);
      router.refresh();
    };
    document.addEventListener("visibilitychange", seen);
  };
  return <form action="/seller/customers/carts/whatsapp" method="post" target="_blank" rel="noopener" onSubmit={refreshOnReturn} {...props} />;
}
