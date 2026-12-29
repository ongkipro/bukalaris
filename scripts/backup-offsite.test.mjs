// scripts/backup-offsite.sh against a small S3 stand-in on this machine that checks every signature itself.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), "backup-offsite.sh");
const HEALTH = resolve(dirname(SCRIPT), "db-backup-health.sh");
const KEY_ID = "testkeyid";
const SECRET = "testsecret";
const skip = spawnSync("age", ["--version"]).status === 0 || process.env.CI ? false : "age is not installed"; // in CI a missing tool fails instead of skipping

const hmac = (key, text) => createHmac("sha256", key).update(text).digest();
function signed(req) {
  const m = /Credential=([^/]+)\/(\d+)\/auto\/s3\/aws4_request, ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]+)/.exec(req.headers.authorization ?? "");
  if (!m || m[1] !== KEY_ID) return false;
  const canonical = [req.method, req.url, "", ...m[3].split(";").map((h) => `${h}:${req.headers[h]}`), "", m[3], req.headers["x-amz-content-sha256"]].join("\n");
  const text = ["AWS4-HMAC-SHA256", req.headers["x-amz-date"], `${m[2]}/auto/s3/aws4_request`, createHash("sha256").update(canonical).digest("hex")].join("\n");
  return hmac(["auto", "s3", "aws4_request"].reduce(hmac, hmac(`AWS4${SECRET}`, m[2])), text).toString("hex") === m[4];
}

async function setup(t, answer = {}) {
  const root = mkdtempSync(join(tmpdir(), "bukalaris-offsite-test-"));
  const dumps = join(root, "dumps"), media = join(root, "media"), tmp = join(root, "tmp"), status = join(root, "status");
  for (const d of [dumps, media, tmp]) mkdirSync(d);
  const stored = new Map();
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c)).on("end", () => {
      const body = Buffer.concat(chunks);
      if (!signed(req)) return res.writeHead(403).end();
      if (req.method === "HEAD") return res.writeHead(stored.has(req.url) ? 200 : 404).end();
      if (answer.put) return res.writeHead(answer.put).end();
      if (req.headers["if-none-match"] === "*" && stored.has(req.url)) return res.writeHead(answer.locked ? 409 : 412).end();
      stored.set(req.url, body);
      res.writeHead(200, { ETag: `"${answer.etag ?? createHash("md5").update(body).digest("hex")}"` }).end();
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });
  const identity = join(root, "identity");
  execFileSync("age-keygen", ["-o", identity], { stdio: "ignore" });
  const recipient = execFileSync("age-keygen", ["-y", identity], { encoding: "utf8" }).trim();
  const run = (env = {}, args = ["--files", `media=${media}`]) => new Promise((done) => {
    const child = spawn("bash", [SCRIPT, "--dir", dumps, "--status", status, ...args], { env: {
      PATH: process.env.PATH, TMPDIR: tmp, R2_TEST_ENDPOINT: `http://127.0.0.1:${server.address().port}`, R2_ACCOUNT_ID: "a".repeat(32), R2_BUCKET: "backup-test",
      R2_ACCESS_KEY_ID: KEY_ID, R2_SECRET_ACCESS_KEY: SECRET, BACKUP_ENCRYPTION_RECIPIENT: recipient, ...env } });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    child.on("close", (code) => done({ code, out, status: readFileSync(status, "utf8"), left: readdirSync(tmp) }));
  });
  const dump = (name, body, age = 0) => { writeFileSync(join(dumps, name), body); const at = Date.now() / 1000 - age; utimesSync(join(dumps, name), at, at); };
  const open = (path) => execFileSync("age", ["-d", "-i", identity], { input: stored.get(path) });
  return { stored, run, dump, open, media, dumps, status, identity };
}

test("the newest dump and the files arrive encrypted, open with the offline key, and are stored once", { skip }, async (t) => {
  const s = await setup(t);
  s.dump("bukalaris-old.dump", "PGDMP old", 7200);
  s.dump("bukalaris-new.dump", "PGDMP buyer 0812");
  writeFileSync(join(s.media, "photo.webp"), "picture");
  const first = await s.run();
  assert.equal(first.code, 0, first.out);
  assert.match(first.status, /^status=ok\ntimestamp=\d+\n$/);
  assert.deepEqual(first.left, [], "nothing stays in the temporary folder");
  const db = "/backup-test/db/bukalaris-new.dump.age";
  assert.equal(s.stored.size, 2);
  assert.ok(!s.stored.get(db).includes("buyer"), "the bucket sees ciphertext only");
  assert.equal(s.open(db).toString(), "PGDMP buyer 0812");
  const files = [...s.stored.keys()].find((k) => k.startsWith("/backup-test/files/media-"));
  assert.equal(execFileSync("tar", ["-xOf", "-", "./photo.webp"], { input: s.open(files) }).toString(), "picture");
  const health = spawnSync("bash", [HEALTH, "--dir", s.dumps, "--offsite-status", s.status, "--require-offsite"], { encoding: "utf8" });
  assert.equal(health.status, 0, health.stderr);

  const before = s.stored.get(db);
  const again = await s.run();
  assert.equal(again.code, 0, again.out);
  assert.equal(s.stored.get(db), before, "a stored copy is never replaced");
});

test("with a bucket lock a stored copy answers 409: that is no failure, a 409 without a stored copy is", { skip }, async (t) => {
  const s = await setup(t, { locked: true });
  s.dump("bukalaris-a.dump", "PGDMP a");
  assert.equal((await s.run()).code, 0);
  const again = await s.run();
  assert.equal(again.code, 0, again.out);
  assert.match(again.out, /already stored/);
  const refused = await setup(t, { put: 409 });
  refused.dump("bukalaris-a.dump", "PGDMP a");
  const r = await refused.run();
  assert.equal(r.code, 1);
  assert.match(r.out, /HTTP 409/);
});

test("a refused upload, another checksum and a wrong key each leave status=failed", { skip }, async (t) => {
  for (const [answer, env, says] of [[{ put: 500 }, {}, /HTTP 500/], [{ etag: "0".repeat(32) }, {}, /another checksum/], [{}, { R2_SECRET_ACCESS_KEY: "wrong" }, /HTTP 403/]]) {
    const s = await setup(t, answer);
    s.dump("bukalaris-a.dump", "PGDMP a");
    const r = await s.run(env);
    assert.equal(r.code, 1);
    assert.match(r.out, says);
    assert.match(r.status, /^status=failed\n/);
    assert.deepEqual(r.left, []);
    assert.ok(!r.out.includes(SECRET));
  }
});

test("a missing or cut dump, a missing setting, a secret key as recipient and a foreign endpoint send nothing", { skip }, async (t) => {
  const s = await setup(t);
  assert.match((await s.run()).out, /no dump matches/);
  s.dump("bukalaris-a.dump", "half a file");
  assert.match((await s.run()).out, /not a finished custom-format dump/);
  s.dump("bukalaris-a.dump", "PGDMP a");
  for (const [env, says] of [
    [{ R2_BUCKET: "" }, /R2_BUCKET is not set/],
    [{ BACKUP_ENCRYPTION_RECIPIENT: "AGE-SECRET-KEY-1ABC" }, /never the secret key/],
    [{ R2_TEST_ENDPOINT: "http://example.com:80" }, /on this machine only/],
  ]) {
    const r = await s.run(env);
    assert.equal(r.code, 1);
    assert.match(r.out, says);
    assert.match(r.status, /^status=failed\n/);
    assert.ok(!r.out.includes("AGE-SECRET-KEY-1ABC"));
  }
  assert.equal(s.stored.size, 0);
});
