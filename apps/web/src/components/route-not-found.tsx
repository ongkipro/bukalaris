"use client";

import { Panel } from "@/components/console-section";
import { RequestCode } from "@/components/request-code";
import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Not found inside a console (ADMIN-UI section 6): the menu stays, and the way out is the list this address belongs to, else the console's home. `lists` are [address, name]. */
export function RouteNotFound({ home, lists }: { home: string; lists: readonly (readonly [href: string, name: string])[] }) {
  const path = usePathname();
  const list = lists.filter(([href]) => path.startsWith(`${href}/`)).sort((a, b) => b[0].length - a[0].length)[0];
  return (
    <Panel data-not-found className="mx-auto max-w-xl justify-items-start">
      <div>
        <h1 className="text-lg font-semibold">Halaman tidak ditemukan</h1>
        <p className="mt-1 text-sm text-muted-foreground">Alamat ini tidak ada, atau datanya sudah dihapus.</p>
      </div>
      <RequestCode />
      <Link href={list?.[0] ?? home} className={buttonVariants({ variant: "outline" })}>{list ? `Ke ${list[1]}` : "Ke halaman utama"}</Link>
    </Panel>
  );
}
