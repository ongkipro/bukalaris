"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { SearchForm } from "./search-form";
import { inStore } from "./submenu-closer";

/** The header's search field. `keepQuery`: on the search page it holds the words searched for, because there it is the only field on a wide page. */
export function HeaderSearch({ base, keepQuery }: { base: string; keepQuery: boolean }) {
  const onSearch = inStore(usePathname()) === "/search";
  const words = useSearchParams().get("q") ?? "";
  const q = keepQuery && onSearch ? words : "";
  return <SearchForm key={q} id="sf-search-header" base={base} q={q} className="sf-search-top w-full max-w-xs" />;
}
