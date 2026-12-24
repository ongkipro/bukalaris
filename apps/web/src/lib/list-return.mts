// Pure: tested in packages/db/test/t183-list-return.test.ts.

/**
 * Where a row action or the back link of a record goes: the list itself with the tab, search and page it was opened from, never another address. `known`:
 * the parameters of that list; anything else in the address is dropped. A row links to its record with `?back=${encodeURIComponent(here)}`.
 */
export function listReturn(back: unknown, list: string, known?: readonly string[]) {
  const query = new URLSearchParams(typeof back === "string" && back.startsWith(`${list}?`) ? back.slice(list.length + 1) : "");
  for (const key of [...query.keys()]) if (key === "saved" || key === "error" || (known && !known.includes(key))) query.delete(key);
  return query.size ? `${list}?${query}` : list;
}
