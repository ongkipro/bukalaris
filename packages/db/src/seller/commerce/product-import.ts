import { and, eq, inArray, sql } from "drizzle-orm";
import { product } from "../../schema.ts";
import { DomainError, requireCap, type SellerScope } from "../../platform/scoped.ts";
import { inStore } from "../../platform/tenant.ts";
import { createDraftProducts, createProductInput, type DraftProduct } from "./catalog.ts";

// Products from a CSV file. One row is one variant; rows with the same name are one product. Everything becomes a new draft, all rows or none:
// no row changes a product that exists, no image is fetched. The preview and the save read the same text with the same rules.

export const IMPORT_MAX_ROWS = 200;
export const IMPORT_MAX_BYTES = 512 * 1024;
const COLUMNS = ["nama", "deskripsi", "varian", "sku", "harga", "stok", "berat_gram", "warna", "ukuran"] as const;
const REQUIRED = ["nama", "harga", "berat_gram"] as const satisfies readonly (typeof COLUMNS)[number][];
type Column = (typeof COLUMNS)[number];

/** The byte order mark makes Excel read the file as UTF-8. */
export const IMPORT_TEMPLATE = `\uFEFF${[
  COLUMNS.join(","),
  "Kaos Polos,Katun 24s,Hitam / M,KP-HTM-M,75000,10,200,Hitam,M",
  "Kaos Polos,,Hitam / L,KP-HTM-L,80000,8,220,Hitam,L",
  'Gelas Keramik,"Isi 300 ml, aman untuk microwave",,GLS-01,45000,20,400,,',
].join("\r\n")}\r\n`;

/** `line`: the row as a spreadsheet counts it, the header being row 1. */
export type ImportRow = { line: number; title: string; variant: string; price: number | null; stock: number | null; errors: string[] };
export type ImportPreview = {
  /** The whole file is refused; there are no rows. */
  error: string | null;
  rows: ImportRow[];
  products: number;
  /** Names of the file that the store already has: they become new products all the same. */
  existing: string[];
};
type Parsed = Omit<ImportPreview, "existing"> & { drafts: DraftProduct[] };

/** RFC 4180 with `,`, `;` (Excel with Indonesian settings) or a tab, whichever the header row uses. Null when a quote is never closed. */
export function cellsOf(text: string): string[][] | null {
  const header = /^[^\r\n]*/.exec(text)![0];
  const delimiter = [",", ";", "\t"].reduce((a, b) => (header.split(b).length > header.split(a).length ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    rows.push([...row, cell]);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (quoted) return null;
  if (cell || row.length) endRow();
  return rows;
}

/** `75000`, `75.000` or `Rp 75.000`. Anything else is refused, never guessed: `75,000` and `75.5` could be read a thousand times too low or too high. */
export function wholeNumber(raw: string): number | null {
  const s = raw.replace(/^rp\.?\s*/i, "");
  return /^(\d{1,15}|[1-9]\d{0,2}(\.\d{3}){1,4})$/.test(s) ? Number(s.replaceAll(".", "")) : null;
}

function parse(raw: string): Parsed {
  const refuse = (error: string): Parsed => ({ error, rows: [], products: 0, drafts: [] });
  if (Buffer.byteLength(raw) > IMPORT_MAX_BYTES) return refuse(`File maksimal ${IMPORT_MAX_BYTES / 1024} KB.`);
  const text = raw.replace(/^\uFEFF/, "");
  // eslint-disable-next-line no-control-regex -- these are what is looked for: Postgres text cannot hold NUL, and a spreadsheet file (.xlsx) is full of them
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/.test(text)) return refuse("File tidak terbaca. Simpan sebagai CSV UTF-8, lalu pilih lagi.");
  const table = cellsOf(text);
  if (!table) return refuse('Ada tanda kutip (") yang tidak ditutup. Perbaiki, lalu pilih lagi.');
  const width = table[0]?.length ?? 0;
  const header = (table[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  while (header.at(-1) === "") header.pop();
  const missing = REQUIRED.filter((c) => !header.includes(c));
  if (missing.length) return refuse(`Kolom ${missing.join(", ")} tidak ada. Pakai baris judul dari contoh file.`);
  const odd = header.find((h, i) => !(COLUMNS as readonly string[]).includes(h) || header.indexOf(h) !== i);
  if (odd !== undefined) return refuse(`Kolom “${odd}” tidak dikenal atau berulang. Pakai baris judul dari contoh file.`);
  const body = table.slice(1).map((cells, i) => ({ cells, line: i + 2 })).filter(({ cells }) => cells.some((c) => c.trim()));
  if (!body.length) return refuse("Belum ada produk di file ini.");
  if (body.length > IMPORT_MAX_ROWS) return refuse(`File berisi ${body.length} baris. Maksimal ${IMPORT_MAX_ROWS} baris per file.`);

  const drafts = new Map<string, DraftProduct>();
  const firstLine = new Map<string, number>(); // one variant once per product
  const names = new Set<string>();
  const rows = body.map(({ cells, line }): ImportRow => {
    const cell = (c: Column) => (cells[header.indexOf(c)] ?? "").trim();
    const errors: string[] = [];
    const number = (c: Column, label: string) => {
      const typed = cell(c);
      const n = typed ? wholeNumber(typed) : null;
      if (typed && n === null) errors.push(`${label} “${typed.slice(0, 40)}” tidak terbaca. Tulis 75000 atau 75.000.`);
      return { typed, n };
    };
    const price = number("harga", "Harga");
    const stock = number("stok", "Stok");
    const weight = number("berat_gram", "Berat");
    if (!price.typed) errors.push("Harga wajib diisi.");
    // Also when the extra cell is empty: an unquoted comma moves every later cell one column on, and a SKU would be read as the price.
    if (cells.length > width) errors.push("Isi baris ini melebihi jumlah kolom. Teks yang memakai koma harus diapit tanda kutip.");
    const color = cell("warna");
    const size = cell("ukuran");
    const variant = cell("varian") || [color, size].filter(Boolean).join(" / ") || "Default";
    const parsed = createProductInput.safeParse({
      title: cell("nama"),
      description: cell("deskripsi"),
      variant: { title: variant, sku: cell("sku"), price: price.n ?? 0, stock: stock.n ?? 0, weightGrams: weight.typed && weight.n === null ? 1 : weight.n, color, size },
    });
    if (!parsed.success) {
      const label: Record<string, string> = { description: "Deskripsi: ", "variant.title": "Varian: ", "variant.sku": "SKU: ", "variant.price": "Harga: ", "variant.stock": "Stok: " };
      errors.push(...parsed.error.issues.map((i) => (label[i.path.join(".")] ?? "") + i.message));
    }
    const name = cell("nama").toLowerCase();
    if (name) {
      names.add(name);
      const same = JSON.stringify([name, variant, color, size].map((v) => v.toLowerCase()));
      if (firstLine.has(same)) errors.push(`Sama dengan baris ${firstLine.get(same)}: varian produk ini harus berbeda.`);
      else firstLine.set(same, line);
    }
    if (parsed.success && !errors.length) {
      const { title, description, variant: v } = parsed.data;
      const draft = drafts.get(name) ?? { title, description: "", variants: [] };
      draft.description ||= description;
      draft.variants.push(v);
      drafts.set(name, draft);
    }
    return { line, title: cell("nama").slice(0, 200), variant: variant.slice(0, 120), price: price.n, stock: stock.n ?? (stock.typed ? null : 0), errors };
  });
  return { error: null, rows, products: names.size, drafts: [...drafts.values()] };
}

/** What the file would create, with every problem named by its row. Writes nothing. */
export async function previewProductImport(scope: SellerScope, text: string): Promise<ImportPreview> {
  requireCap(scope, "catalog.write");
  const { drafts, ...preview } = parse(text);
  const names = [...new Set(drafts.map((d) => d.title.toLowerCase()))];
  const existing = names.length
    ? await inStore(scope, ({ exec }) => exec.selectDistinct({ title: product.title }).from(product).where(and(eq(product.storeId, scope.storeId), inArray(sql`lower(${product.title})`, names))))
    : [];
  return { ...preview, existing: existing.map((p) => p.title) };
}

/** Reads the text again (what the browser sends back is not trusted) and creates every product as a draft, or none. */
export async function importProducts(scope: SellerScope, text: string): Promise<{ products: number }> {
  requireCap(scope, "catalog.write");
  const { error, rows, drafts } = parse(text);
  if (error) throw new DomainError("import_file", error);
  const bad = rows.find((r) => r.errors.length);
  if (bad) throw new DomainError("import_row", `Baris ${bad.line}: ${bad.errors[0]}`);
  await createDraftProducts(scope, drafts);
  return { products: drafts.length };
}
