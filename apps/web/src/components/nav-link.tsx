"use client";

import { navCurrent, navItem } from "@/components/console-nav";
import { cn } from "cn";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Flat sidebar item (Affiliate portal): `aria-current="page"` on the active section (exact match or a sub-route), but
 * "/admin", "/affiliate" and the "/seller" overview (T-41) only for themselves.
 */
export function NavLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const pathname = usePathname();
  const root = href.split("/").length <= 2 || href === "/seller";
  const current = pathname === href || (!root && pathname.startsWith(`${href}/`));
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={cn(navItem, current && navCurrent, className)}>
      {children}
    </Link>
  );
}
