import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// T-44: the Google Product Taxonomy file committed under data/ (taxonomy-with-ids.en-US.txt, version line kept) and the one
// idempotent upsert built from it. Migration 0033 carries this statement verbatim (test/t44-taxonomy.test.ts compares them);
// a refresh is a new migration holding the statement built from the new file. A second run changes no row, and the
// Google numeric id is the key, so stored product.google_category_id values survive every refresh.

export const TAXONOMY_FILE = fileURLToPath(new URL("../../../data/google-product-taxonomy.en-US.txt", import.meta.url));

export type TaxonomyRow = { id: number; path: string; name: string; parentId: number | null; isLeaf: boolean };

/** Parse `<id> - <A> > <B> > <C>` lines; the parent is the row whose path is the prefix. */
export function parseTaxonomy(text: string): { version: string; rows: TaxonomyRow[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const version = /^# Google_Product_Taxonomy_Version: (\S+)$/.exec(lines[0] ?? "")?.[1];
  if (!version) throw new Error("taxonomy: missing version line");
  const byPath = new Map<string, number>();
  const parsed = lines.slice(1).map((l) => {
    const m = /^([1-9][0-9]*) - (.+)$/.exec(l);
    if (!m) throw new Error(`taxonomy: bad line ${JSON.stringify(l)}`);
    const id = Number(m[1]);
    const path = m[2]!.trim();
    if (byPath.has(path)) throw new Error(`taxonomy: duplicate path ${path}`);
    byPath.set(path, id);
    return { id, path };
  });
  const parents = new Set<number>();
  const rows = parsed.map(({ id, path }) => {
    const segments = path.split(" > ");
    const parentPath = segments.slice(0, -1).join(" > ");
    const parentId = parentPath ? byPath.get(parentPath) : null;
    if (parentId === undefined) throw new Error(`taxonomy: no parent for ${path}`);
    if (parentId !== null) parents.add(parentId);
    return { id, path, name: segments.at(-1)!, parentId };
  });
  return { version, rows: rows.map((r) => ({ ...r, isLeaf: !parents.has(r.id) })) };
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** One INSERT … ON CONFLICT statement; rows are parent-first in the file, and the self FK is checked at statement end anyway. */
export function taxonomySeedSql(text = readFileSync(TAXONOMY_FILE, "utf8")): string {
  const { version, rows } = parseTaxonomy(text);
  const values = rows.map((r) => `(${r.id}, ${lit(r.path)}, ${lit(r.name)}, ${r.parentId ?? "NULL"}, ${r.isLeaf})`).join(",\n");
  return (
    `-- Google Product Taxonomy ${version} (en-US), ${rows.length} rows\n` +
    `INSERT INTO public.product_taxonomy (id, path, name, parent_id, is_leaf) VALUES\n${values}\n` +
    `ON CONFLICT (id) DO UPDATE SET path = EXCLUDED.path, name = EXCLUDED.name, parent_id = EXCLUDED.parent_id, is_leaf = EXCLUDED.is_leaf\n` +
    `WHERE (product_taxonomy.path, product_taxonomy.name, product_taxonomy.parent_id, product_taxonomy.is_leaf) IS DISTINCT FROM (EXCLUDED.path, EXCLUDED.name, EXCLUDED.parent_id, EXCLUDED.is_leaf);`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(taxonomySeedSql());
