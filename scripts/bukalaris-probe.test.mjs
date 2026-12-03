import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROBE = resolve(HERE, "bukalaris-probe.sh");

function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("PROBE_")) delete env[key];
  }
  return env;
}

function runProbe(args) {
  return new Promise((resolvePromise) => {
    execFile("bash", [PROBE, ...args], { encoding: "utf8", env: cleanEnv() }, (error, stdout, stderr) => {
      resolvePromise({ status: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

function listen(server) {
  return new Promise((resolvePromise) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolvePromise(addr.port);
    });
  });
}

function close(server) {
  return new Promise((resolvePromise) => {
    server.closeAllConnections?.();
    server.close(() => resolvePromise());
  });
}

function pathModeHandler(overrides = {}) {
  let reqCount = 0;
  return (req, res) => {
    reqCount += 1;
    assert.equal(req.method, "GET", "probe must never send non-GET requests");
    const custom = overrides[req.url];
    if (typeof custom === "function") return custom(req, res, reqCount);
    if (req.url === "/api/health" || req.url === "/api/ready" || req.url === "/login" || req.url === "/s/toko-a") {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end("ok");
    }
    if (req.url === "/admin") {
      res.writeHead(307, { location: "/login?next=%2Fadmin" });
      return res.end();
    }
    res.writeHead(404);
    return res.end("not found");
  };
}

function hostModeHandler(platformRoot, storeRoot, overrides = {}) {
  return (req, res) => {
    assert.equal(req.method, "GET", "probe must never send non-GET requests");
    const host = (req.headers.host || "").replace(/:\d+$/, "").toLowerCase();
    const key = `${host}${req.url}`;
    if (typeof overrides[key] === "function") return overrides[key](req, res);

    if (req.url === "/api/health" || req.url === "/api/ready") {
      res.writeHead(200);
      return res.end("ok");
    }
    if (host === platformRoot) {
      if (req.url === "/") { res.writeHead(200); return res.end("apex"); }
      res.writeHead(404); return res.end("404");
    }
    if (host === `owner.${platformRoot}`) {
      if (req.url === "/login") { res.writeHead(200); return res.end("owner login"); }
      if (req.url === "/") { res.writeHead(307, { location: "/login?next=%2Fadmin" }); return res.end(); }
      res.writeHead(404); return res.end("404");
    }
    if (host === `app.${platformRoot}` || host === `affiliate.${platformRoot}` || host === `buyer.${platformRoot}`) {
      if (req.url === "/login") { res.writeHead(200); return res.end("login"); }
      res.writeHead(404); return res.end("404");
    }
    if (host === `checkout.${platformRoot}`) {
      res.writeHead(404); return res.end("404");
    }
    if (host === `logs.${platformRoot}`) {
      if (req.url === "/") { res.writeHead(200); return res.end("updates"); }
      res.writeHead(404); return res.end("404");
    }
    if (host === `toko-a.${storeRoot}`) {
      if (req.url === "/") { res.writeHead(200); return res.end("storefront"); }
      res.writeHead(404); return res.end("404");
    }
    res.writeHead(404);
    res.end("unknown host");
  };
}

test("CLI rejects missing option values and invalid numeric/port values with exit code 2", async () => {
  const missing = await runProbe(["--min-tls-days"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /requires a value/);

  const octal = await runProbe(["--polls", "08"]);
  assert.equal(octal.status, 2);
  assert.match(octal.stderr, /positive integer/);

  const badPort = await runProbe(["--port", "70000"]);
  assert.equal(badPort.status, 2);
  assert.match(badPort.stderr, /1 and 65535/);
});

test("path mode passes when health, ready, login, admin redirect and storefront match", async () => {
  const server = http.createServer(pathModeHandler());
  const port = await listen(server);
  try {
    const res = await runProbe(["--mode", "path", "--base-url", `http://127.0.0.1:${port}`, "--store-slug", "toko-a", "--polls", "2", "--poll-delay", "0"]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /probe: mode=path polls=2 checks=10\/10 tls=skipped status=ok/);
  } finally {
    await close(server);
  }
});

test("path mode fails when /api/ready returns 503 or /admin does not redirect to /login", async () => {
  const server = http.createServer(
    pathModeHandler({
      "/api/ready": (_req, res) => { res.writeHead(503); res.end("down"); },
      "/admin": (_req, res) => { res.writeHead(200); res.end("leaked"); },
    }),
  );
  const port = await listen(server);
  try {
    const res = await runProbe(["--mode", "path", "--base-url", `http://127.0.0.1:${port}`, "--store-slug", ""]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /FAIL \[path:ready\].*expected=200 got=503/);
    assert.match(res.stderr, /FAIL \[path:admin-auth-redirect\].*expected=302,307 got=200/);
    assert.match(res.stdout, /checks=2\/4 .*status=FAILED/);
  } finally {
    await close(server);
  }
});

test("path mode catches a rolling-swap failure on the second consecutive poll", async () => {
  let readyCalls = 0;
  const server = http.createServer(
    pathModeHandler({
      "/api/ready": (_req, res) => {
        readyCalls += 1;
        res.writeHead(readyCalls === 1 ? 200 : 503);
        res.end();
      },
    }),
  );
  const port = await listen(server);
  try {
    const res = await runProbe(["--mode", "path", "--base-url", `http://127.0.0.1:${port}`, "--store-slug", "", "--polls", "2", "--poll-delay", "0"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /FAIL \[path:ready\].*got=503/);
    assert.match(res.stdout, /polls=2 checks=7\/8 .*status=FAILED/);
  } finally {
    await close(server);
  }
});

test("host mode passes across implemented surfaces by default and supports optional buyer/logs hosts", async () => {
  const server = http.createServer(hostModeHandler("bukalaris.test", "shop.test"));
  const port = await listen(server);
  try {
    const baseRes = await runProbe([
      "--mode", "host",
      "--scheme", "http",
      "--port", String(port),
      "--platform-root", "bukalaris.test",
      "--store-root", "shop.test",
      "--store-slug", "toko-a",
      "--connect-to", `127.0.0.1:${port}`,
    ]);
    assert.equal(baseRes.status, 0, baseRes.stderr);
    assert.match(baseRes.stdout, /probe: mode=host polls=1 checks=30\/30 tls=skipped status=ok/);

    const fullRes = await runProbe([
      "--mode", "host",
      "--scheme", "http",
      "--port", String(port),
      "--platform-root", "bukalaris.test",
      "--store-root", "shop.test",
      "--store-slug", "toko-a",
      "--check-buyer",
      "--check-logs",
      "--connect-to", `127.0.0.1:${port}`,
    ]);
    assert.equal(fullRes.status, 0, fullRes.stderr);
    assert.match(fullRes.stdout, /probe: mode=host polls=1 checks=39\/39 tls=skipped status=ok/);
  } finally {
    await close(server);
  }
});

test("host mode fails when DOM-5 retirement 404 is violated (e.g. /checkout open on owner, app or affiliate)", async () => {
  const server = http.createServer(
    hostModeHandler("bukalaris.test", "shop.test", {
      "owner.bukalaris.test/checkout": (_req, res) => { res.writeHead(200); res.end("wrong"); },
      "app.bukalaris.test/checkout": (_req, res) => { res.writeHead(302, { location: "/login" }); res.end(); },
      "affiliate.bukalaris.test/checkout": (_req, res) => { res.writeHead(200); res.end("wrong"); },
      "bukalaris.test/admin": (_req, res) => { res.writeHead(307, { location: "/login" }); res.end(); },
    }),
  );
  const port = await listen(server);
  try {
    const res = await runProbe([
      "--mode", "host",
      "--scheme", "http",
      "--port", String(port),
      "--platform-root", "bukalaris.test",
      "--store-root", "shop.test",
      "--store-slug", "toko-a",
      "--connect-to", `127.0.0.1:${port}`,
    ]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /FAIL \[owner:retire-checkout\].*expected=404 got=200/);
    assert.match(res.stderr, /FAIL \[app:retire-checkout\].*expected=404 got=302/);
    assert.match(res.stderr, /FAIL \[affiliate:retire-checkout\].*expected=404 got=200/);
    assert.match(res.stderr, /FAIL \[apex:retire-admin\].*expected=404 got=307/);
    assert.match(res.stdout, /checks=26\/30 .*status=FAILED/);
  } finally {
    await close(server);
  }
});

test("https TLS check verifies trust by default, passes for 30d cert with --insecure-tls and fails for 2d cert", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-probe-tls-"));
  const makeCert = (name, days) => {
    const key = join(dir, `${name}.key`);
    const cert = join(dir, `${name}.crt`);
    const gen = spawnSync(
      "openssl",
      ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", String(days), "-subj", "/CN=bukalaris.test"],
      { encoding: "utf8" },
    );
    assert.equal(gen.status, 0, gen.stderr);
    return { key: readFileSync(key), cert: readFileSync(cert) };
  };

  try {
    const goodServer = https.createServer(makeCert("good", 30), pathModeHandler());
    const goodPort = await listen(goodServer);
    try {
      // Without --insecure-tls, untrusted self-signed cert must fail both HTTP and TLS verification.
      const strictFail = await runProbe([
        "--mode", "path",
        "--base-url", `https://127.0.0.1:${goodPort}`,
        "--store-slug", "",
        "--min-tls-days", "14",
      ]);
      assert.equal(strictFail.status, 1);
      assert.match(strictFail.stderr, /FAIL \[tls:127\.0\.0\.1\] TLS handshake\/trust verification failed/);

      const ok = await runProbe([
        "--mode", "path",
        "--base-url", `https://127.0.0.1:${goodPort}`,
        "--store-slug", "",
        "--min-tls-days", "14",
        "--insecure-tls",
      ]);
      assert.equal(ok.status, 0, ok.stderr);
      assert.match(ok.stdout, /probe: mode=path polls=1 checks=5\/5 tls=checked status=ok/);
    } finally {
      await close(goodServer);
    }

    const soonServer = https.createServer(makeCert("soon", 2), pathModeHandler());
    const soonPort = await listen(soonServer);
    try {
      const fail = await runProbe([
        "--mode", "path",
        "--base-url", `https://127.0.0.1:${soonPort}`,
        "--store-slug", "",
        "--min-tls-days", "14",
        "--insecure-tls",
      ]);
      assert.equal(fail.status, 1);
      assert.match(fail.stderr, /FAIL \[tls:127\.0\.0\.1\] certificate expires within 14d/);
      assert.match(fail.stdout, /checks=4\/5 tls=checked status=FAILED/);
    } finally {
      await close(soonServer);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
