export const HOST_STORE_HEADER = "x-bl-host-store";
export const WWW_REDIRECT_HEADER = "x-bl-www-redirect";
/** Path and query of an affiliate portal request, for the sign-in that returns to it: a layout cannot read its own address. */
export const AFFILIATE_PATH_HEADER = "x-bl-affiliate-path";

/**
 * T-130 (D-58): names of cookies that the request carried more than once. The proxy computes this from the raw header (T82).
 * In pages and actions the cookie header can already be merged by name: Next writes the request cookies, merged with the
 * cookies the proxy sets, back to the request as soon as anything reads them (Next 16.5.1 reads draft mode before every
 * action). Unlike the headers above, a list that arrives with the request is kept (`duplicateCookieList`).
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

/**
 * The list the proxy passes on: the names repeated in the raw header, added to any list the request already carries.
 * A list can only refuse, so a client's own list can only refuse the client. Next's internal hops (a redirect render or
 * a forwarded action in one-host path mode) carry the first pass's list on a cookie header that is already merged.
 */
export function duplicateCookieList(inbound: string | null, raw: string): string {
  const names = new Set((inbound ?? "").split(",").map((name) => name.trim()).filter(Boolean));
  for (const name of duplicateCookieNames(raw)) names.add(name);
  return [...names].join(",");
}
