export { listReturn } from "./list-return.mts";

/** Rows of one page in every numbered list of the consoles (D-91). */
export const PAGE_SIZE = 25;

/** `?page=` as the numbered lists read it; anything that is no page number is page one. */
export const parsePage = (v: unknown) => (typeof v === "string" && /^[1-9][0-9]{0,5}$/.test(v) ? Number(v) : 1);

/** One page of a list that is already in memory. A page past the end shows the last one, so a link kept from a longer list still opens rows. */
export function pageOf<T>(all: readonly T[], page: number, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(all.length / size));
  const at = Math.min(page, pages);
  return { rows: all.slice((at - 1) * size, at * size), page: at, pages, total: all.length };
}

/** The numbers a pager shows: the first, the last and the neighbours of the current one; 0 stands for a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  const wanted = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return wanted.flatMap((n, i) => {
    const gap = n - (wanted[i - 1] ?? n);
    return gap === 2 ? [n - 1, n] : gap > 2 ? [0, n] : [n]; // a gap of one number is that number
  });
}

/**
 * Several paged lists on one page: every list has its own query parameter, and moving through one keeps the place in the others. `anchor` is the
 * section the link lands on, so the reader stays at the list they are turning. `keep`: other parts of the address every page keeps, such as a period.
 */
export function listPages<K extends string>(path: string, keys: readonly K[], sp: Record<string, string | string[] | undefined>, keep: Record<string, string> = {}) {
  return <T,>(key: K, rows: readonly T[], anchor: string, size?: number) => ({
    ...pageOf(rows, parsePage(sp[key]), size),
    href: (n: number) => {
      const query = new URLSearchParams([...Object.entries(keep), ...keys.flatMap((k) => { const at = k === key ? n : parsePage(sp[k]); return at > 1 ? [[k, String(at)]] : []; })]);
      return `${path}${query.size ? `?${query}` : ""}#${anchor}`;
    },
  });
}
