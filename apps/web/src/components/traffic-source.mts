import type { TrafficSource } from "@bukalaris/db";

// Where a visit came from (T-180, D-96), read once at its start. A click id alone names an ad only where the network adds it to ads alone: Facebook and Instagram
// put `fbclid` on every outgoing link, so without a paid `utm_medium` it is social traffic, not an ad the seller paid for.

const PAID = /(^|[^a-z])(cpc|ppc|cpm|cpv|cpa|paid|ads?|iklan)([^a-z]|$)/;
const SOCIAL = /(^|[^a-z])(facebook|fb|instagram|ig|meta|tiktok|threads|twitter|x|youtube|yt|pinterest|linkedin|telegram)([^a-z]|$)/;
const META = /(^|[^a-z])(facebook|fb|instagram|ig|meta)([^a-z]|$)/;
const SEARCH = /(^|[^a-z])(google|bing|yahoo|duckduckgo|yandex|ecosia)([^a-z]|$)/;
const WHATSAPP = /(^|[^a-z])(whatsapp|wa)([^a-z]|$)/;

const within = (host: string, domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));
const SOCIAL_HOSTS = ["facebook.com", "fb.com", "instagram.com", "tiktok.com", "threads.net", "threads.com", "twitter.com", "x.com", "t.co", "youtube.com", "youtu.be", "pinterest.com", "pin.it", "linkedin.com", "lnkd.in", "t.me", "com.facebook.katana", "com.instagram.android", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill"];

export function trafficSourceOf(query: string, referrer: string, ownHost: string, affiliate = false): TrafficSource {
  const q = new URLSearchParams(query);
  const utm = (k: string) => (q.get(`utm_${k}`) ?? "").toLowerCase();
  const from = utm("source");
  const medium = utm("medium");
  if (affiliate || /affiliate|afiliasi/.test(medium)) return "affiliate";
  if (q.has("gclid") || q.has("gbraid") || q.has("wbraid")) return "google_ads";
  if (q.has("ttclid")) return "tiktok_ads";
  if (PAID.test(medium)) {
    if (META.test(from) || q.has("fbclid")) return "meta_ads";
    if (/tiktok/.test(from)) return "tiktok_ads";
    return /google|youtube/.test(from) ? "google_ads" : "other";
  }
  if (from) return WHATSAPP.test(from) ? "whatsapp" : SOCIAL.test(from) ? "social" : SEARCH.test(from) ? "search" : "other";
  if (q.has("fbclid")) return "social";
  let host: string;
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return "direct"; // no referrer
  }
  if (host === ownHost) return "direct";
  if (within(host, ["whatsapp.com", "wa.me", "com.whatsapp", "com.whatsapp.w4b"])) return "whatsapp";
  if (within(host, SOCIAL_HOSTS)) return "social";
  if (/^(www\.)?google\.[a-z.]+$/.test(host) || within(host, ["bing.com", "search.yahoo.com", "duckduckgo.com", "yandex.com", "ecosia.org", "search.brave.com", "com.google.android.googlequicksearchbox"])) return "search";
  return "other";
}
