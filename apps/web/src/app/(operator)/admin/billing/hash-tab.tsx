"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const TAB: Record<string, string> = { toko: "toko", paket: "paket", harga: "paket", ppn: "paket", kontrol: "paket" };

/** An address from before the tabs (`/admin/billing#paket`): the server never sees the `#`, so the browser opens the tab that part stands on now. */
export function HashTab() {
  const router = useRouter();
  useEffect(() => {
    const [id, url] = [window.location.hash.slice(1), new URL(window.location.href)];
    if (!Object.hasOwn(TAB, id) || url.searchParams.has("tab")) return;
    url.searchParams.set("tab", TAB[id]!);
    router.replace(`${url.pathname}${url.search}#${id}`);
  }, [router]);
  return null;
}
