/** Where one numbered page starts (D-91). A page past the end becomes the last one, so a link kept from a longer list still opens rows. */
export function pageAt(total: number, page: number, size: number): { page: number; pages: number; offset: number } {
  const pages = Math.max(1, Math.ceil(total / size));
  const at = Math.min(Math.max(1, page), pages);
  return { page: at, pages, offset: (at - 1) * size };
}

/** Typed search text, trimmed and bounded. */
export const searchText = (raw: unknown): string => (typeof raw === "string" ? raw.trim().slice(0, 100) : "");
/** Typed text as a literal part of a LIKE pattern: `%`, `_` and `\` lose their meaning. */
export const containing = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;
