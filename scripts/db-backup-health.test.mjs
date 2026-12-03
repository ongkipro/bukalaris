import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, "db-backup-health.sh");
const NOW = 1_800_000_000;

function cleanEnv(overrides = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("BACKUP_")) delete env[key];
  }
  return { ...env, BACKUP_NOW_EPOCH: String(NOW), ...overrides };
}

function runHealth(args, env = {}, cwd) {
  return spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    cwd,
    env: cleanEnv(env),
  });
}

function makeDump(dir, name, ageSeconds, content = "PGDMP-stub-content") {
  const full = join(dir, name);
  writeFileSync(full, content);
  const mtime = NOW - ageSeconds;
  utimesSync(full, mtime, mtime);
  return full;
}

test("CLI rejects missing option values, leading-zero integers, and whitespace/slash patterns with exit code 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-bk-cli-"));
  const cwdDir = mkdtempSync(join(tmpdir(), "bukalaris-bk-cwd-"));
  try {
    const victim = makeDump(cwdDir, "victim.txt", 30 * 86400, "must survive");

    const missing = runHealth(["--dir"]);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /requires a value/);

    const octal = runHealth(["--dir", dir, "--interval-seconds", "08"]);
    assert.equal(octal.status, 2);
    assert.match(octal.stderr, /positive integer/);

    const wsPattern = runHealth(["--prune", "--dir", dir, "--pattern", "a *.txt"], {}, cwdDir);
    assert.equal(wsPattern.status, 2);
    assert.match(wsPattern.stderr, /whitespace/);
    assert.equal(existsSync(victim), true, "file in $PWD must never be touched");

    const slashPattern = runHealth(["--prune", "--dir", dir, "--pattern", "../*.txt"], {}, cwdDir);
    assert.equal(slashPattern.status, 2);
    assert.equal(existsSync(victim), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(cwdDir, { recursive: true, force: true });
  }
});

test("healthy when newest dump is within 2x interval and offsite upload succeeded within bound", () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-bk-ok-"));
  try {
    makeDump(dir, "bukalaris-20261203T100000Z.dump", 5_400);
    makeDump(dir, "bukalaris-20261203T110000Z.dump", 1_800);
    const statusFile = join(dir, "offsite.status");
    writeFileSync(statusFile, `status=ok\ntimestamp=${NOW - 1_500}\nfile=bukalaris-20261203T110000Z.dump\n`);

    const res = runHealth(["--dir", dir, "--interval-seconds", "3600", "--offsite-status", statusFile]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /backup-health: status=ok newest=bukalaris-20261203T110000Z\.dump .*age_s=1800 max_age_s=7200 count=2 offsite=ok/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unhealthy when newest dump is older than 2x schedule interval", () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-bk-stale-"));
  try {
    makeDump(dir, "bukalaris-20261203T080000Z.dump", 7_201);
    const res = runHealth(["--dir", dir, "--interval-seconds", "3600"]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /UNHEALTHY: newest dump bukalaris-20261203T080000Z\.dump is stale \(7201s > 7200s\)/);
    assert.match(res.stdout, /backup-health: status=unhealthy/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unhealthy when no dump exists or newest dump is empty (0 bytes)", () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-bk-empty-"));
  try {
    const emptyDir = runHealth(["--dir", dir]);
    assert.equal(emptyDir.status, 1);
    assert.match(emptyDir.stderr, /no backup dump matching/);

    makeDump(dir, "bukalaris-20261203T120000Z.dump", 60, "");
    const zeroBytes = runHealth(["--dir", dir]);
    assert.equal(zeroBytes.status, 1);
    assert.match(zeroBytes.stderr, /is empty \(0 bytes\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("unhealthy when offsite upload failed, is stale, is missing, or is required without path", () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-bk-offsite-"));
  try {
    makeDump(dir, "bukalaris-20261203T120000Z.dump", 300);

    const noPath = runHealth(["--dir", dir, "--require-offsite"]);
    assert.equal(noPath.status, 1);
    assert.match(noPath.stderr, /offsite status file required/);

    const missing = runHealth(["--dir", dir, "--offsite-status", join(dir, "missing.status")]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /missing or unreadable/);

    const failedFile = join(dir, "failed.status");
    writeFileSync(failedFile, `status=failed\ntimestamp=${NOW - 100}\n`);
    const failed = runHealth(["--dir", dir, "--offsite-status", failedFile]);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /last offsite upload failed/);

    const staleFile = join(dir, "stale.status");
    writeFileSync(staleFile, `status=ok\ntimestamp=${NOW - 9_000}`); // no trailing newline on purpose
    const stale = runHealth(["--dir", dir, "--interval-seconds", "3600", "--offsite-status", staleFile]);
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /last offsite upload is stale \(9000s > 7200s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("age-based pruning deletes dumps older than retention days and never prunes by file count", () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-bk-prune-"));
  try {
    // 25 recent dumps (simulating frequent deploys/backups): ALL 25 must be kept under 14-day age retention.
    for (let i = 0; i < 25; i += 1) {
      makeDump(dir, `bukalaris-recent-${String(i).padStart(2, "0")}.dump`, i * 3600);
    }
    // 2 expired dumps (15 days and 30 days old): both must be removed.
    const old15 = makeDump(dir, "bukalaris-old-15d.dump", 15 * 86400);
    const old30 = makeDump(dir, "bukalaris-old-30d.dump", 30 * 86400);
    // 1 non-dump file older than 30 days: must never be touched.
    const keepOther = makeDump(dir, "notes.txt", 30 * 86400, "keep me");

    const res = runHealth(["--prune", "--dir", dir, "--retention-days", "14"]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /backup-prune: .*retention_days=14 removed=2 kept=25/);
    assert.equal(existsSync(old15), false);
    assert.equal(existsSync(old30), false);
    assert.equal(existsSync(keepOther), true);
    assert.equal(readdirSync(dir).filter((f) => f.endsWith(".dump")).length, 25);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("age-based pruning never deletes the sole newest dump even if it is older than retention days", () => {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-bk-keep-newest-"));
  try {
    const oldest = makeDump(dir, "bukalaris-very-old.dump", 40 * 86400);
    const newer = makeDump(dir, "bukalaris-old-but-newest.dump", 20 * 86400);

    const res = runHealth(["--prune", "--dir", dir, "--retention-days", "14"]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /removed=1 kept=1/);
    assert.equal(existsSync(oldest), false);
    assert.equal(existsSync(newer), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
