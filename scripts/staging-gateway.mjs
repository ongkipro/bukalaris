// The public door of the staging stack (docker-compose.staging.yml): asks for a password, then passes the request on as localhost.
// The application only simulates couriers, payments and mail while its own address is localhost, so the public name is translated here:
// host, origin, redirects, and links inside pages.
import { createHash, timingSafeEqual } from "node:crypto";
import http from "node:http";

const { STAGING_HOST: host, STAGING_PASSWORD: password, STAGING_UPSTREAM: upstream = "localhost" } = process.env;
if (!host || !password || password.length < 16) throw new Error("STAGING_HOST and STAGING_PASSWORD (16 characters or more) are required");
const inner = "http://localhost:3630", outer = `https://${host}`;
const digest = (value) => createHash("sha256").update(value).digest();
const expected = digest(`staging:${password}`);
const allowed = (header = "") => header.startsWith("Basic ") && timingSafeEqual(digest(Buffer.from(header.slice(6), "base64")), expected);
const HIDE = { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" };

http.createServer((req, res) => {
  if (req.url === "/gateway-health") return void res.writeHead(200).end("ok");
  if (req.headers.host !== host) return void res.writeHead(421, HIDE).end();
  if (!allowed(req.headers.authorization)) return void res.writeHead(401, { ...HIDE, "www-authenticate": 'Basic realm="Staging", charset="UTF-8"' }).end("Staging: masuk dulu.");
  const headers = { ...req.headers, host: "localhost:3630" };
  for (const name of ["origin", "referer"]) if (headers[name]) headers[name] = headers[name].replace(outer, inner);
  for (const name of ["authorization", "accept-encoding", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port"]) delete headers[name];
  const up = http.request({ host: upstream, port: 3630, method: req.method, path: req.url, headers }, (answer) => {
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
}).listen(8080);
