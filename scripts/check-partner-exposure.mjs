// T-240 (ADR-0018): the detail of a provider's partner programme is private and this repository is public. The words are kept as hashes, so this file
// does not print them either. Applied migrations are append-only and stay as they are.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const PRIVATE = new Set(["8e03d72ccf664670", "35f787c876a53fec", "a0445885c3c35bcf", "1647d3ee3927bd48", "2d45141aec3a3237", "34a3da107aeb372b", "be10b313298ed1ef"]);
const hash = (word) => createHash("sha256").update(word).digest("hex").slice(0, 16);
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8" }).split("\n").filter((f) => /\.(md|tsx?|mjs|js|json|ya?ml|sql|sh|txt)$/.test(f) && !f.startsWith("packages/db/drizzle/") && f !== "pnpm-lock.yaml");
const seen = new Map();
const isPrivate = (word) => seen.get(word) ?? (seen.set(word, PRIVATE.has(hash(word))), seen.get(word));
const found = [];
for (const file of files) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch { continue; } // deleted in the working tree
  text.split("\n").forEach((line, i) => {
    const words = line.toLowerCase().match(/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*/g) ?? [];
    const parts = words.flatMap((w) => { const s = w.split("/"); return [...s, ...s.slice(1).map((x, n) => `${s[n]}/${x}`)]; });
    if (parts.some(isPrivate)) found.push(`${file}:${i + 1}`);
  });
}
if (found.length) {
  console.error(`Private partner detail in a public file (ADR-0018):\n${found.join("\n")}`);
  process.exit(1);
}
console.log(`partner exposure: ${files.length} files, nothing private`);
