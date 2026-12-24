import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// Browsers compile an input's `pattern` with the `v` flag and ignore the whole check when it does not compile, for example on `[A-Za-z0-9_-]` with its bare hyphen.
it("every input pattern compiles the way a browser compiles it", () => {
  const root = fileURLToPath(new URL("../../../apps/web/src/", import.meta.url));
  const found = globSync("**/*.tsx", { cwd: root }).flatMap((file) =>
    [...readFileSync(root + file, "utf8").matchAll(/\bpattern=(?:"([^"]+)"|\{[^"\n]*"([^"\n]+)")/g)].map((m) => ({ file, pattern: (m[1] ?? m[2])! })));
  expect(found.length).toBeGreaterThan(30);
  const compiles = (p: string) => { try { return !!new RegExp(`^(?:${p})$`, "v"); } catch { return false; } };
  expect(found.filter((f) => !compiles(f.pattern))).toEqual([]);
});
