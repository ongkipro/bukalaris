/** T-191: the platform notices this browser put away. Ids only, on the seller pages only; a notice lives 30 days at most, so does the cookie. */
export const NOTICE_AWAY = "bl_notice_away";
const ids = (value: string | undefined) => (value ?? "").split(".").filter((v) => /^\d{1,15}$/.test(v)).map(Number);
export const noticesAway = ids;
/** The cookie to write after `id` was put away: the latest 40 are kept. */
export const noticeAwayCookie = (cookies: string, id: number, secure: boolean) => {
  const before = ids(new RegExp(`(?:^|; )${NOTICE_AWAY}=([\\d.]*)`).exec(cookies)?.[1]);
  return `${NOTICE_AWAY}=${[...new Set([...before, id])].slice(-40).join(".")}; Path=/seller; Max-Age=2592000; SameSite=Lax${secure ? "; Secure" : ""}`;
};
