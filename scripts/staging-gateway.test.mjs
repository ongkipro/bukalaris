import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

// The door of the staging site, as a process of its own in front of a small app that answers what it was sent.
const HOST = "staging.test", KEY = randomBytes(32).toString("hex");
const script = (name) => new URL(name, import.meta.url).pathname;
const children = [];
let app, port, output = "";

const free = async () => { const s = http.createServer().listen(0, "127.0.0.1"); await once(s, "listening"); const { port: p } = s.address(); s.close(); await once(s, "close"); return p; };
async function gateway(linkKey) {
  const p = await free();
  const child = spawn(process.execPath, [script("staging-gateway.mjs")], { env: { STAGING_HOST: HOST, STAGING_LINK_KEY: linkKey, STAGING_UPSTREAM: "127.0.0.1", STAGING_UPSTREAM_PORT: String(app.address().port), STAGING_PORT: String(p) } });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (output += d));
  for (let i = 0; i < 100; i++) { if ((await ask("/gateway-health", {}, p).catch(() => null))?.status === 200) return p; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error(`the gateway did not start: ${output}`);
}
const ask = (path, headers = {}, p = port, method = "GET") => new Promise((resolve, reject) => {
  http.request({ host: "127.0.0.1", port: p, path, method, headers: { host: HOST, ...headers } }, (res) => {
    let body = ""; res.setEncoding("utf8");
    res.on("data", (d) => (body += d)).on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on("error", reject).end();
});
const signed = (end, key = KEY) => `__Host-staging=${end}.${createHmac("sha256", key).update(`staging-cookie:${end}`).digest("hex")}`;
const now = () => Math.floor(Date.now() / 1000);

// What React sends: a row per line, and a long text as `id:T<bytes in hex>,<text>` with the next row right behind it.
const long = (address) => `{"url":"${address}/s/a","review":"Enak — <b>pasti</b> & murah ${"x".repeat(1100)}"}`;
const rows = (address) => `1:["$","a",null,{"href":"${address}/login"}]\n37:T${Buffer.byteLength(long(address)).toString(16)},${long(address)}14:["$","p",null,{"src":"${address}/é.png"}]\n`;
const INNER = "http://localhost:3630", script1 = (text) => `<script nonce="n">self.__next_f.push([1,${JSON.stringify(text).replace(/[<>&]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`)}])</script>`;
const cut = [rows(INNER).slice(0, 52), rows(INNER).slice(52, 700), rows(INNER).slice(700)];
const pages = { "/rows": ["text/x-component", rows(INNER)], "/page": ["text/html; charset=utf-8", `<a href="${INNER}/seller">é</a>${cut.map(script1).join("<i></i>")}</html>`], "/plain": ["text/html", `<a href="${INNER}/">x</a>`] };

before(async () => {
  app = http.createServer((req, res) => pages[req.url] ? res.writeHead(200, { "content-type": pages[req.url][0] }).end(pages[req.url][1]) : res.writeHead(200, { "content-type": "application/json", "set-cookie": "app=1; Path=/" }).end(JSON.stringify({ url: req.url, headers: req.headers }))).listen(0, "127.0.0.1");
  await once(app, "listening");
  port = await gateway(KEY);
});
after(() => { for (const c of children) c.kill(); app.close(); });

test("everybody opens the shops and the seller screens, without a password and hidden from search engines", async () => {
  for (const path of ["/", "/s/toko-a", "/seller", "/login", "/api/health", "/administrasi", "/s/admin", "/seller?next=/admin"]) {
    const r = await ask(path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers["x-robots-tag"], "noindex, nofollow");
    assert.equal(r.headers["www-authenticate"], undefined);
  }
});

test("the Owner console and the mailbox need the link, however the path is written, and a wrong key answers exactly the same", async () => {
  const none = await ask("/admin");
  assert.equal(none.status, 403);
  assert.equal(none.headers["www-authenticate"], undefined, "no password is asked for");
  const plain = ({ status, headers: { date: _, ...headers }, body }) => ({ status, headers, body });
  for (const path of ["/admin/", "/admin?a=1", "/admin/approvals", "/admin.rsc", "/ADMIN", "/%61dmin", "/%2561dmin", "//admin", "/%2Fadmin", "/x/../admin", "/x/%2e%2e/admin", "/.%5cadmin", "/%E0%A4%A", "/dev/outbox", "/dev/outbox/1", `/admin?masuk=${KEY}`]) assert.deepEqual(plain(await ask(path)), plain(none), path.slice(0, 20));
  assert.equal((await ask("/admin", {}, port, "POST")).status, 403);
  for (const path of ["/?masuk=wrong", `/?masuk=${"0".repeat(64)}`, "/?masuk=", `/?masuk=${KEY}0`, `/?masuk=${KEY.toUpperCase()}`]) assert.equal((await ask(path)).headers["set-cookie"][0], "app=1; Path=/", "no cookie of the gateway");
  assert.ok(!(await ask(`/?masuk=${KEY}`, {}, port, "POST")).headers["set-cookie"][0].startsWith("__Host-staging"));
});

test("the right key sets the cookie and redirects; the cookie opens the site and never reaches the app", async () => {
  const before = now();
  const r = await ask(`/?masuk=${KEY}`);
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, "/");
  assert.equal(r.headers["cache-control"], "no-store");
  const [value, ...attributes] = r.headers["set-cookie"][0].split("; ");
  assert.deepEqual(attributes, ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=2592000"]);
  const end = Number(/^__Host-staging=(\d+)\./.exec(value)[1]);
  assert.ok(end >= before + 2_592_000 && end <= now() + 2_592_000);
  assert.ok(!JSON.stringify(r.headers).includes(KEY) && !r.body.includes(KEY), "the key is not in the answer");

  const page = await ask("/admin?x=1", { cookie: `a=1; ${value}; session=abc=` });
  assert.equal(page.status, 200);
  assert.deepEqual(page.headers["set-cookie"], ["app=1; Path=/"], "the app's own cookies pass back");
  const got = JSON.parse(page.body);
  assert.equal(got.url, "/admin?x=1");
  assert.equal(got.headers.cookie, "a=1; session=abc=", "the app's own cookies pass, without ours");
  assert.equal("cookie" in JSON.parse((await ask("/", { cookie: value })).body).headers, false);
});

test("an expired, altered or foreign cookie does not open the console", async () => {
  assert.equal((await ask("/admin", { cookie: signed(now() + 60) })).status, 200, "the control");
  const good = signed(now() + 60);
  for (const [why, cookie] of [
    ["expired", signed(now() - 1)],
    ["another key", signed(now() + 60, randomBytes(32).toString("hex"))],
    ["a later end with an old signature", good.replace(/=\d+\./, `=${now() + 9999}.`)],
    ["no signature", `__Host-staging=${now() + 60}`],
    ["the key itself", `__Host-staging=${KEY}`],
    ["another name", good.replace("__Host-staging", "staging")],
  ]) assert.equal((await ask("/admin", { cookie })).status, 403, why);
});

test("a credential a browser still sends from before, and a bad cookie, do no harm and are not passed on", async () => {
  const headers = { authorization: "Basic c3RhZ2luZzpvbGQ=", cookie: `${signed(now() - 1)}; a=1` };
  const r = await ask("/", headers);
  assert.equal(r.status, 200);
  const got = JSON.parse(r.body).headers;
  assert.equal(got.authorization, undefined);
  assert.equal(got.cookie, "a=1");
  assert.equal((await ask("/admin", headers)).status, 403);
});

test("without a key nothing opens the console", async () => {
  const off = await gateway("");
  assert.equal((await ask("/", {}, off)).status, 200);
  for (const [path, cookie] of [["/admin", "a=1"], ["/admin", signed(now() + 60, "")]]) assert.equal((await ask(path, { cookie }, off)).status, 403);
  assert.equal((await ask(`/?masuk=${KEY}`, {}, off)).status, 200);
});

test("nothing was logged", () => assert.equal(output, ""));

test("staging.sh link makes the key once, in a private file, and prints the link", () => {
  const dir = mkdtempSync(join(tmpdir(), "staging-link-"));
  try {
    const file = join(dir, "staging.env");
    const link = (env = {}) => execFileSync("bash", [script("staging.sh"), "link"], { env: { PATH: process.env.PATH, HOME: dir, STAGING_ENV_FILE: file, ...env }, encoding: "utf8", stdio: "pipe" }).trim();
    const first = link({ STAGING_HOST: HOST });
    assert.match(first, /^https:\/\/staging\.test\/\?masuk=[0-9a-f]{64}$/);
    assert.equal(link({ STAGING_HOST: HOST }), first);
    assert.equal(readFileSync(file, "utf8").match(/^STAGING_LINK_KEY=/gm).length, 1);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.throws(() => link(), /STAGING_HOST/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("the public address replaces localhost and the stated length of a long text follows, so that the browser gets every row", async () => {
  const outer = `https://${HOST}`;
  assert.equal((await ask("/rows")).body, rows(outer));
  assert.equal((await ask("/plain")).body, `<a href="${outer}/">x</a>`);
  const { body } = await ask("/page");
  assert.ok(body.startsWith(`<a href="${outer}/seller">é</a>`) && body.endsWith("</html>"));
  const pushed = [...body.matchAll(/<script nonce="n">self\.__next_f\.push\(\[1,(".*?")\]\)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.equal(pushed.length, 3);
  assert.equal(pushed.join(""), rows(outer));
  assert.ok(!body.includes("<b>"), "text of a shop cannot close the script");
});
