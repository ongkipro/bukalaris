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
const HOST = "staging.test", PASSWORD = "only-for-this-test-0123", KEY = randomBytes(32).toString("hex");
const basic = `Basic ${Buffer.from(`staging:${PASSWORD}`).toString("base64")}`;
const script = (name) => new URL(name, import.meta.url).pathname;
const children = [];
let app, port, output = "";

const free = async () => { const s = http.createServer().listen(0, "127.0.0.1"); await once(s, "listening"); const { port: p } = s.address(); s.close(); await once(s, "close"); return p; };
async function gateway(linkKey) {
  const p = await free();
  const child = spawn(process.execPath, [script("staging-gateway.mjs")], { env: { STAGING_HOST: HOST, STAGING_PASSWORD: PASSWORD, STAGING_LINK_KEY: linkKey, STAGING_UPSTREAM: "127.0.0.1", STAGING_UPSTREAM_PORT: String(app.address().port), STAGING_PORT: String(p) } });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (output += d));
  for (let i = 0; i < 100; i++) { if ((await ask("/gateway-health", {}, p).catch(() => null))?.status === 200) return p; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error(`the gateway did not start: ${output}`);
}
const ask = (path, headers = {}, p = port, method = "GET") => new Promise((resolve, reject) => {
  http.request({ host: "127.0.0.1", port: p, path, method, headers: { host: HOST, ...headers } }, (res) => {
    let body = "";
    res.on("data", (d) => (body += d)).on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on("error", reject).end();
});
const signed = (end, key = KEY) => `__Host-staging=${end}.${createHmac("sha256", key).update(`staging-cookie:${end}`).digest("hex")}`;
const now = () => Math.floor(Date.now() / 1000);

before(async () => {
  app = http.createServer((req, res) => res.writeHead(200, { "content-type": "application/json", "set-cookie": "app=1; Path=/" }).end(JSON.stringify({ url: req.url, headers: req.headers }))).listen(0, "127.0.0.1");
  await once(app, "listening");
  port = await gateway(KEY);
});
after(() => { for (const c of children) c.kill(); app.close(); });

test("without a credential it is 401, and a wrong key answers exactly the same", async () => {
  const none = await ask("/");
  assert.equal(none.status, 401);
  const plain = ({ status, headers: { date: _, ...headers }, body }) => ({ status, headers, body });
  for (const path of ["/?masuk=wrong", `/?masuk=${"0".repeat(64)}`, "/?masuk=", `/?masuk=${KEY}0`, `/?masuk=${KEY.toUpperCase()}`, `/seller?masuk=${KEY}`]) assert.deepEqual(plain(await ask(path)), plain(none), path.slice(0, 16));
  assert.equal((await ask(`/?masuk=${KEY}`, {}, port, "POST")).status, 401);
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

  const page = await ask("/seller?x=1", { cookie: `a=1; ${value}; session=abc=` });
  assert.equal(page.status, 200);
  assert.deepEqual(page.headers["set-cookie"], ["app=1; Path=/"], "the app's own cookies pass back");
  const got = JSON.parse(page.body);
  assert.equal(got.url, "/seller?x=1");
  assert.equal(got.headers.cookie, "a=1; session=abc=", "the app's own cookies pass, without ours");
  assert.equal("cookie" in JSON.parse((await ask("/", { cookie: value })).body).headers, false);
});

test("an expired, altered or foreign cookie is 401", async () => {
  assert.equal((await ask("/", { cookie: signed(now() + 60) })).status, 200, "the control");
  const good = signed(now() + 60);
  for (const [why, cookie] of [
    ["expired", signed(now() - 1)],
    ["another key", signed(now() + 60, randomBytes(32).toString("hex"))],
    ["a later end with an old signature", good.replace(/=\d+\./, `=${now() + 9999}.`)],
    ["no signature", `__Host-staging=${now() + 60}`],
    ["the key itself", `__Host-staging=${KEY}`],
    ["another name", good.replace("__Host-staging", "staging")],
  ]) assert.equal((await ask("/", { cookie })).status, 401, why);
});

test("the password still works, and it does not reach the app; a bad cookie beside it does no harm and is not passed on", async () => {
  const r = await ask("/", { authorization: basic, cookie: `${signed(now() - 1)}; a=1` });
  assert.equal(r.status, 200);
  const { headers } = JSON.parse(r.body);
  assert.equal(headers.authorization, undefined);
  assert.equal(headers.cookie, "a=1");
  assert.equal((await ask("/", { authorization: `Basic ${Buffer.from("staging:wrong").toString("base64")}` })).status, 401);
});

test("without a key there is no link and no cookie opens the site; the password does", async () => {
  const off = await gateway("");
  assert.equal((await ask("/?masuk=", {}, off)).status, 401);
  assert.equal((await ask(`/?masuk=${KEY}`, {}, off)).status, 401);
  assert.equal((await ask("/", { cookie: signed(now() + 60, "") }, off)).status, 401);
  assert.equal((await ask("/", { authorization: basic }, off)).status, 200);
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
