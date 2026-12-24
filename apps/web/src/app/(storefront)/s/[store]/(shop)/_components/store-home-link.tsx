"use client";

import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";
import { useParams } from "next/navigation";

/** The way back from the store's 404: a not-found file gets no params, so the path-mode address is read here. `viaHost`: the store has its own host. */
export function StoreHomeLink({ viaHost }: { viaHost: boolean }) {
  const { store } = useParams<{ store: string }>();
  return <Link href={viaHost ? "/" : `/s/${store}`} className={buttonVariants({ size: "lg", className: "mt-4 h-11 px-6 font-semibold" })}>Lihat semua produk</Link>;
}
