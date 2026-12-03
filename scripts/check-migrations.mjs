#!/usr/bin/env node
// Read-only Drizzle migration journal guard (DEL-2, T-77).
// Verifies strictly increasing `when`, 1:1 mapping between _journal.json entries and *.sql files,
// and unique sequential idx/tag values. No DB connection, network, secrets, or writes.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SAFE_TAG = /^[A-Za-z0-9_-]+$/;

/** Validate a Drizzle migrations folder; exported so check-migrations.test.mjs can run against temp copies. */
export function checkMigrations(drizzleDir) {
  const problems = [];
  const journalPath = join(drizzleDir, "meta", "_journal.json");
  if (!existsSync(journalPath)) {
    return { problems: [`missing journal: ${journalPath}`], entries: 0, sqlFiles: 0 };
  }

  let journal;
  try {
    journal = JSON.parse(readFileSync(journalPath, "utf8"));
  } catch (err) {
    return { problems: [`invalid JSON in _journal.json: ${err instanceof Error ? err.message : String(err)}`], entries: 0, sqlFiles: 0 };
  }

  if (!journal || !Array.isArray(journal.entries) || journal.entries.length === 0) {
    return { problems: ["_journal.json must contain a non-empty entries array"], entries: 0, sqlFiles: 0 };
  }

  const sqlFiles = readdirSync(drizzleDir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".sql"))
    .map((d) => d.name)
    .sort();
  const sqlSet = new Set(sqlFiles);

  const seenIdx = new Set();
  const seenTag = new Set();
  let prevWhen = null;

  for (let i = 0; i < journal.entries.length; i++) {
    const entry = journal.entries[i];
    if (!entry || typeof entry !== "object") {
      problems.push(`entry[${i}]: must be an object`);
      continue;
    }

    const { idx, when, tag } = entry;
    if (!Number.isInteger(idx) || idx < 0) {
      problems.push(`entry[${i}]: invalid idx ${JSON.stringify(idx)}`);
    } else if (seenIdx.has(idx)) {
      problems.push(`entry[${i}]: duplicate idx ${idx}`);
    } else {
      seenIdx.add(idx);
      if (idx !== i) problems.push(`entry[${i}]: non-sequential idx ${idx} (expected ${i})`);
    }

    if (typeof tag !== "string" || !SAFE_TAG.test(tag)) {
      problems.push(`entry[${i}]: invalid tag ${JSON.stringify(tag)}`);
    } else {
      if (seenTag.has(tag)) {
        problems.push(`entry[${i}]: duplicate tag "${tag}"`);
      } else {
        seenTag.add(tag);
      }
      const sqlFile = `${tag}.sql`;
      if (!sqlSet.has(sqlFile)) {
        problems.push(`entry[${i}] (${tag}): missing SQL file ${sqlFile}`);
      }
    }

    if (!Number.isSafeInteger(when) || when <= 0) {
      problems.push(`entry[${i}] (${tag ?? "?"}): invalid when ${JSON.stringify(when)}`);
    } else {
      if (prevWhen !== null && when <= prevWhen) {
        problems.push(`entry[${i}] (${tag ?? "?"}): when (${when}) does not strictly increase after ${prevWhen}`);
      }
      prevWhen = prevWhen === null ? when : Math.max(prevWhen, when);
    }
  }

  for (const file of sqlFiles) {
    const tag = file.slice(0, -4);
    if (!seenTag.has(tag)) {
      problems.push(`SQL file missing from _journal.json: ${file}`);
    }
  }

  return { problems, entries: journal.entries.length, sqlFiles: sqlFiles.length };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dir = process.argv[2] ? resolve(process.argv[2]) : resolve(root, "packages/db/drizzle");
  const result = checkMigrations(dir);
  if (result.problems.length > 0) {
    console.error(`migrations:check failed (${result.problems.length} problem${result.problems.length === 1 ? "" : "s"}):`);
    for (const p of result.problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`migrations:check ok (${result.entries} entries, ${result.sqlFiles} SQL files)`);
}
