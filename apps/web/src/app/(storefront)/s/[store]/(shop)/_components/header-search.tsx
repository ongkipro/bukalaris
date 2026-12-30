"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { SearchForm } from "./search-form";
import { inStore } from "./submenu-closer";

/** The header's search field. On the search page it holds the words searched for, because there it is the only field on a wide page. */
export function HeaderSearch({ base }: { base: string }) {
  const words = useSearchParams().get("q") ?? "";
  const q = inStore(usePathname()) === "/search" ? words : "";
  return <SearchForm key={q} id="sf-search-header" base={base} q={q} className="sf-search-top w-full" />;
}
