"use client";

import { focusRow, ROWS, useRowKeys } from "@/components/list-keys";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

const CONTROL = "a,button,input,label,select,textarea,summary,[role=menuitem],[role=dialog],[role=alertdialog]";
const pathOf = (href: string) => href.split(/[?#]/, 1)[0];

/** The table the focus is in; else the list of the page: one that stands by itself or under a toolbar. A table in a panel of a home or a report leaves the arrows to scrolling. */
function listOf(): HTMLElement | null {
  const inside = document.activeElement?.closest<HTMLElement>("#main table");
  if (inside) return inside.querySelector(ROWS) ? inside : null;
  const first = document.querySelector<HTMLElement>(`#main ${ROWS}`)?.closest<HTMLElement>("table") ?? null;
  return first?.closest("[data-panel]") && !document.querySelector("#main [data-list-toolbar]") ? null : first;
}

/**
 * A click anywhere on a `<TableRow href>` opens it (D-88). Only a shortcut for the mouse: every row still holds a real link for keyboard and screen readers.
 * The keys of a list (`useRowKeys`) work in every table with such rows. Coming back from a record to a list that shows it puts the focus on its row again.
 */
export function RowLinks() {
  const router = useRouter();
  useRowKeys(listOf, {});
  const at = usePathname();
  const before = useRef(at);
  useEffect(() => {
    const open = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || !(e.target instanceof Element) || e.target.closest(CONTROL)) return;
      const href = e.target.closest<HTMLElement>("tr[data-href]")?.dataset.href;
      if (!href || window.getSelection()?.toString()) return;
      if (e.metaKey || e.ctrlKey) window.open(href, "_blank", "noopener");
      else router.push(href);
    };
    document.addEventListener("click", open);
    return () => document.removeEventListener("click", open);
  }, [router]);
  useEffect(() => {
    const came = before.current;
    before.current = at;
    if (came === at) return;
    const find = () => {
      const free = !document.activeElement || document.activeElement === document.body || document.activeElement.id === "main";
      const row = free ? [...document.querySelectorAll<HTMLElement>("tr[data-href]")].find((r) => pathOf(r.dataset.href!) === came) : undefined;
      if (row) focusRow(row);
      return !free || !!row;
    };
    if (find()) return;
    const seen = new MutationObserver(() => { if (find()) seen.disconnect(); });
    seen.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(() => seen.disconnect(), 3000); // a slow list is still being drawn
    return () => { seen.disconnect(); clearTimeout(timer); };
  }, [at]);
  return null;
}
