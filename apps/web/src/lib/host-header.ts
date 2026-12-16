export const HOST_STORE_HEADER = "x-bl-host-store";
export const WWW_REDIRECT_HEADER = "x-bl-www-redirect";

/**
 * T-130: names of cookies that the request carried more than once. The proxy computes this from the raw header (T82).
 * Next 16.5 rebuilds the cookie header that `headers()` returns in pages and actions from a map keyed by name, which
 * drops repeated names (vercel/next.js#100333). Like the headers above, the proxy always overwrites this one.
 */
export const DUPLICATE_COOKIES_HEADER = "x-bl-duplicate-cookies";
export function duplicateCookieNames(raw: string): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const part of raw.split(";")) {
    const name = part.split("=", 1)[0]!.trim();
    if (name) (seen.has(name) ? repeated : seen).add(name);
  }
  return [...repeated];
}
