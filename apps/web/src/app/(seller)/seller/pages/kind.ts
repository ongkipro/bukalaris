import type { PageKind } from "@bukalaris/db";

/** D-122: pages and articles share their screens and actions; this is all that differs in words and addresses. */
export const KIND: Record<PageKind, { base: string; noun: string; Noun: string; path: (slug: string) => string }> = {
  page: { base: "/seller/pages", noun: "halaman", Noun: "Halaman", path: (slug) => `/${slug}` },
  post: { base: "/seller/blog", noun: "artikel", Noun: "Artikel", path: (slug) => `/blog/${slug}` },
};
