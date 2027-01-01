// The public door of the staging stack (docker-compose.staging.yml): passes requests on as localhost. Everybody may open it, except the Owner console and the
// local mailbox: the demo passwords are public, so those two need the cookie of the sign-in link (owner, 2027-01-01: no password on staging).
// The application only simulates couriers, payments and mail while its own address is localhost, so the public name is translated here:
// host, origin, redirects, and links inside pages.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import http from "node:http";

const { STAGING_HOST: host, STAGING_LINK_KEY: linkKey = "", STAGING_UPSTREAM: upstream = "localhost", STAGING_UPSTREAM_PORT: upstreamPort = "3630", STAGING_PORT: port = "8080" } = process.env;
if (!host) throw new Error("STAGING_HOST is required");
if (linkKey && !/^[0-9a-f]{64}$/.test(linkKey)) throw new Error("STAGING_LINK_KEY must be 32 bytes in hex"); // never print it
const inner = "http://localhost:3630", outer = `https://${host}`;
const digest = (value) => createHash("sha256").update(value).digest();
// Read as the application reads it: escapes, doubled slashes and dots undone, and a path that cannot be read counts as private.
const isPrivate = (url) => {
  try {
    let path = url.split(/[?#]/)[0];
    for (let i = 0; i < 3; i++) path = decodeURIComponent(path);
    path = new URL(`http://x/${path.replaceAll("\\", "/")}`).pathname.replace(/\/{2,}/g, "/").toLowerCase();
    return /^\/(admin|dev)(\/|\.|$)/.test(path);
  } catch {
    return true;
  }
};
// `/?masuk=<key>` once, then a cookie for 30 days: when it ends, and a signature of that. Another key ends every cookie. Without a key there is no link.
const COOKIE = "__Host-staging", DAYS_30 = 2_592_000;
const same = (a, b) => timingSafeEqual(digest(a), digest(b));
const sign = (end) => createHmac("sha256", linkKey).update(`staging-cookie:${end}`).digest("hex");
const cookies = (header = "") => header.split(";").map((c) => c.trim()).filter(Boolean);
const signedIn = (header) => Boolean(linkKey) && cookies(header).some((c) => {
  const [, end, signature] = /^__Host-staging=(\d{1,12})\.([0-9a-f]{64})$/.exec(c) ?? [];
  return end !== undefined && same(signature, sign(end)) && Number(end) > Date.now() / 1000;
});
const linkOpened = (req) => {
  if (!linkKey || req.method !== "GET" || !req.url.startsWith("/?")) return false;
  const given = new URLSearchParams(req.url.slice(2)).get("masuk");
  return given !== null && same(given, linkKey);
};
const HIDE = { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" };

http.createServer((req, res) => {
  if (req.url === "/gateway-health") return void res.writeHead(200).end("ok");
  if (req.headers.host !== host) return void res.writeHead(421, HIDE).end();
  if (linkOpened(req)) {
    const end = Math.floor(Date.now() / 1000) + DAYS_30;
    return void res.writeHead(303, { ...HIDE, location: "/", "referrer-policy": "no-referrer", "set-cookie": `${COOKIE}=${end}.${sign(end)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${DAYS_30}` }).end();
  }
  if (isPrivate(req.url) && !signedIn(req.headers.cookie)) return void res.writeHead(403, { ...HIDE, "content-type": "text/plain; charset=utf-8" }).end("Bagian ini hanya untuk tim. Buka link masuk staging dulu, lalu coba lagi.");
  const headers = { ...req.headers, host: "localhost:3630" };
  for (const name of ["origin", "referer"]) if (headers[name]) headers[name] = headers[name].replace(outer, inner);
  // The app never sees the cookie of the gateway; its own cookies pass.
  if (headers.cookie) headers.cookie = cookies(headers.cookie).filter((c) => !c.startsWith(`${COOKIE}=`)).join("; ");
  if (!headers.cookie) delete headers.cookie;
  for (const name of ["authorization", "accept-encoding", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port"]) delete headers[name];
  const up = http.request({ host: upstream, port: upstreamPort, method: req.method, path: req.url, headers }, (answer) => {
    const out = { ...answer.headers, "x-robots-tag": HIDE["x-robots-tag"] };
    for (const name of ["location", "x-action-redirect", "link", "content-security-policy"]) if (out[name]) out[name] = String(out[name]).replaceAll(inner, outer);
    if (!/text\/html|x-component/.test(out["content-type"] ?? "")) { res.writeHead(answer.statusCode, out); answer.pipe(res); return; }
    // Only where a quoted value starts: the text blocks React counts by length stay as they are.
    const body = [];
    answer.on("data", (part) => body.push(part)).on("end", () => {
      delete out["content-length"]; delete out["transfer-encoding"];
      res.writeHead(answer.statusCode, out); res.end(Buffer.concat(body).toString("utf8").replaceAll(`"${inner}`, `"${outer}`));
    });
  });
  up.on("error", () => { if (!res.headersSent) res.writeHead(502, HIDE); res.end("Staging belum jalan."); });
  req.pipe(up);
}).listen(Number(port));
