import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Provider fixture provenance guard (DEL-2 / 15-DELIVERY-MIGRATIONS "Provider fixtures", T-77, G3).
// Every fixture file under packages/db/test/fixtures/** must declare `_provenance` with either:
//   - kind: "captured"  (ISO date `capturedAt`, non-empty `environment`, sanitized `source`)
//   - kind: "synthetic" (non-empty `environment`, non-empty `source`, non-empty `note`)
// A synthetic fixture can never pose as captured provider evidence, and no secret-shaped key may appear.

const FIXTURES_ROOT = fileURLToPath(new URL("./fixtures", import.meta.url));
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SECRET_SHAPED = /(?:api\/public\/[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{12,}|[A-Za-z0-9_-]*secret[A-Za-z0-9_-]*["']?\s*[:=]\s*["']?[A-Za-z0-9+/=_-]{16,})/i;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out.sort();
}

export function fixtureProvenanceProblems(root: string): { files: string[]; problems: string[] } {
  const files = walk(root);
  const problems: string[] = [];
  if (files.length === 0) {
    problems.push("fixtures directory contains no files");
    return { files, problems };
  }

  for (const file of files) {
    const rel = relative(root, file).replaceAll("\\", "/");
    if (!file.endsWith(".json")) {
      problems.push(`${rel}: provider fixture must be a JSON file with _provenance metadata`);
      continue;
    }

    let raw: string;
    let parsed: unknown;
    try {
      raw = readFileSync(file, "utf8");
      parsed = JSON.parse(raw);
    } catch (err) {
      problems.push(`${rel}: invalid JSON (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }

    if (SECRET_SHAPED.test(raw)) {
      problems.push(`${rel}: contains a secret-shaped token or unredacted provider key`);
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      problems.push(`${rel}: fixture root must be a JSON object carrying _provenance`);
      continue;
    }

    const prov = (parsed as Record<string, unknown>)._provenance;
    if (!prov || typeof prov !== "object" || Array.isArray(prov)) {
      problems.push(`${rel}: missing _provenance marker (captured or synthetic)`);
      continue;
    }

    const p = prov as Record<string, unknown>;
    if (p.kind !== "captured" && p.kind !== "synthetic") {
      problems.push(`${rel}: _provenance.kind must be "captured" or "synthetic" (got ${JSON.stringify(p.kind)})`);
      continue;
    }

    if (typeof p.environment !== "string" || p.environment.trim().length === 0) {
      problems.push(`${rel}: _provenance.environment must be a non-empty string`);
    }
    if (typeof p.source !== "string" || p.source.trim().length === 0) {
      problems.push(`${rel}: _provenance.source must be a non-empty sanitized source string`);
    }

    if (p.kind === "captured") {
      if (typeof p.capturedAt !== "string" || !ISO_DATE.test(p.capturedAt)) {
        problems.push(`${rel}: captured fixture must declare _provenance.capturedAt as YYYY-MM-DD`);
      }
    } else {
      if (typeof p.note !== "string" || p.note.trim().length === 0) {
        problems.push(`${rel}: synthetic fixture must declare a non-empty _provenance.note`);
      }
    }
  }

  return { files, problems };
}

describe("provider fixture provenance (DEL-2, T-77)", () => {
  it("every provider fixture under packages/db/test/fixtures carries valid provenance and no unredacted keys", () => {
    const { files, problems } = fixtureProvenanceProblems(FIXTURES_ROOT);
    expect(files.length).toBeGreaterThanOrEqual(5);
    expect(problems).toEqual([]);
  });

  it("fails on unmarked fixtures, incomplete markers, unknown kinds, non-JSON files and unredacted keys (deliberately broken copy)", () => {
    const dir = mkdtempSync(join(tmpdir(), "bukalaris-fixture-prov-"));
    try {
      mkdirSync(join(dir, "mengantar"), { recursive: true });
      writeFileSync(join(dir, "mengantar/unmarked.json"), JSON.stringify({ success: true, data: {} }));
      writeFileSync(
        join(dir, "mengantar/bad-captured.json"),
        JSON.stringify({ _provenance: { kind: "captured", environment: "prod", source: "GET /api/public/1234567890abcdef1234/address" }, success: true }),
      );
      writeFileSync(
        join(dir, "mengantar/bad-synthetic.json"),
        JSON.stringify({ _provenance: { kind: "synthetic", environment: "synthetic", source: "hand-written" }, success: true }),
      );
      writeFileSync(
        join(dir, "mengantar/good-synthetic.json"),
        JSON.stringify({ _provenance: { kind: "synthetic", environment: "synthetic", source: "AutoLaris H2H spec §3", note: "synthetic contract sample; not live capture" }, success: true }),
      );
      writeFileSync(
        join(dir, "mengantar/json-secret.json"),
        JSON.stringify({
          _provenance: { kind: "synthetic", environment: "synthetic", source: "contract sample", note: "synthetic secret test" },
          client_secret: "0123456789abcdef1234",
        }),
      );
      writeFileSync(join(dir, "mengantar/raw.txt"), "unmarked");

      const { problems } = fixtureProvenanceProblems(dir);
      expect(problems).toContain("mengantar/unmarked.json: missing _provenance marker (captured or synthetic)");
      expect(problems).toContain("mengantar/bad-captured.json: captured fixture must declare _provenance.capturedAt as YYYY-MM-DD");
      expect(problems).toContain("mengantar/bad-captured.json: contains a secret-shaped token or unredacted provider key");
      expect(problems).toContain("mengantar/json-secret.json: contains a secret-shaped token or unredacted provider key");
      expect(problems).toContain("mengantar/bad-synthetic.json: synthetic fixture must declare a non-empty _provenance.note");
      expect(problems).toContain("mengantar/raw.txt: provider fixture must be a JSON file with _provenance metadata");
      expect(problems.some((p) => p.startsWith("mengantar/good-synthetic.json"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
