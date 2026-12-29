"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** Asks the couriers again in place, so what is typed stays. `href` is this same address: without JavaScript it is an ordinary link. */
export function RetryQuote({ href }: { href: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <a
      href={href}
      aria-disabled={pending || undefined}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        if (!pending) start(() => router.refresh());
      }}
      className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
    >
      {pending ? "Memuat…" : "Coba lagi"}
    </a>
  );
}
