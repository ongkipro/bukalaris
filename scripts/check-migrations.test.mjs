import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkMigrations } from "./check-migrations.mjs";

function makeDir(t, entries, sqlFiles) {
  const dir = mkdtempSync(join(tmpdir(), "bukalaris-migrations-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "meta"), { recursive: true });
  writeFileSync(join(dir, "meta", "_journal.json"), JSON.stringify({ version: "7", dialect: "postgresql", entries }, null, 2));
  for (const file of sqlFiles) {
    writeFileSync(join(dir, file), "-- synthetic migration fixture\nSELECT 1;\n");
  }
  return dir;
}

const validEntries = [
  { idx: 0, version: "7", when: 1791298028567, tag: "0000_init", breakpoints: true },
  { idx: 1, version: "7", when: 1791307189483, tag: "0001_next", breakpoints: true },
];

test("valid journal with strictly increasing when and 1:1 SQL files passes", (t) => {
  const dir = makeDir(t, validEntries, ["0000_init.sql", "0001_next.sql"]);
  const result = checkMigrations(dir);
  assert.deepEqual(result.problems, []);
  assert.equal(result.entries, 2);
  assert.equal(result.sqlFiles, 2);
});

test("non-increasing when (equal or lower) fails", (t) => {
  const equalDir = makeDir(t, [validEntries[0], { ...validEntries[1], when: validEntries[0].when }], ["0000_init.sql", "0001_next.sql"]);
  assert.ok(checkMigrations(equalDir).problems.some((p) => p.includes("does not strictly increase")));

  const lowerDir = makeDir(t, [validEntries[0], { ...validEntries[1], when: validEntries[0].when - 1 }], ["0000_init.sql", "0001_next.sql"]);
  assert.ok(checkMigrations(lowerDir).problems.some((p) => p.includes("does not strictly increase")));
});

test("journal entry without its .sql file fails", (t) => {
  const dir = makeDir(t, validEntries, ["0000_init.sql"]);
  assert.ok(checkMigrations(dir).problems.some((p) => p.includes("missing SQL file 0001_next.sql")));
});

test(".sql file without a journal entry fails", (t) => {
  const dir = makeDir(t, validEntries, ["0000_init.sql", "0001_next.sql", "0002_orphan.sql"]);
  assert.ok(checkMigrations(dir).problems.some((p) => p.includes("SQL file missing from _journal.json: 0002_orphan.sql")));
});

test("duplicate idx fails", (t) => {
  const dir = makeDir(t, [validEntries[0], { ...validEntries[1], idx: 0 }], ["0000_init.sql", "0001_next.sql"]);
  assert.ok(checkMigrations(dir).problems.some((p) => p.includes("duplicate idx 0")));
});

test("duplicate tag fails", (t) => {
  const dir = makeDir(t, [validEntries[0], { ...validEntries[1], tag: "0000_init" }], ["0000_init.sql"]);
  assert.ok(checkMigrations(dir).problems.some((p) => p.includes('duplicate tag "0000_init"')));
});

test("non-sequential idx and path-traversal tag fail", (t) => {
  const gapDir = makeDir(t, [validEntries[0], { ...validEntries[1], idx: 2 }], ["0000_init.sql", "0001_next.sql"]);
  assert.ok(checkMigrations(gapDir).problems.some((p) => p.includes("non-sequential idx 2 (expected 1)")));

  const traversalDir = makeDir(t, [validEntries[0], { ...validEntries[1], tag: "../0001_next" }], ["0000_init.sql"]);
  assert.ok(checkMigrations(traversalDir).problems.some((p) => p.includes("invalid tag")));
});

test("repository packages/db/drizzle passes", () => {
  const drizzleDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "packages/db/drizzle");
  const result = checkMigrations(drizzleDir);
  assert.deepEqual(result.problems, []);
  assert.ok(result.entries >= 30);
});
