import type { PaletteHit } from "@/components/command-palette";
import { consoleGate } from "@/lib/console-gate";
import { listStores } from "@bukalaris/db";

const FOUND = 5;

/** The stores behind the console's search field: name, slug or ID, for `tenants.read`. People are looked up on their own audited page, never here. */
export async function GET(request: Request) {
  const g = await consoleGate("/admin/search");
  const headers = { "cache-control": "private, no-store" };
  if (!g.ok) return Response.json({ hits: [] }, { status: 403, headers });
  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 100) ?? "";
  if (!q) return Response.json({ hits: [] }, { headers });
  const { stores } = await listStores(g.op, { q });
  const hits: PaletteHit[] = [
    ...stores.slice(0, FOUND).map((s) => ({ kind: "store" as const, href: `/admin/stores/${s.id}`, label: s.name, note: `${s.slug} · ID ${s.id}${s.status === "suspended" ? " · ditangguhkan" : ""}` })),
    { kind: "store", href: `/admin/stores?${new URLSearchParams({ q })}`, label: `Cari toko “${q}”` },
  ];
  return Response.json({ hits }, { headers });
}
