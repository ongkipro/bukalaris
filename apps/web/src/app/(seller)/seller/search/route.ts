import type { PaletteHit } from "@/components/command-palette";
import { currentUser, seller } from "@/lib/context";
import { angka, rupiah, tanggal } from "@/lib/format";
import { orderStatusLabel, productStatusLabel } from "@/lib/status";
import { can, getOrder, sellerSearch } from "@bukalaris/db";

/** The records behind the console's search field (D-88): this store's orders, customers and products only, read with the member's own scope. */
export async function GET(req: Request) {
  const headers = { "cache-control": "private, no-store" };
  if (!(await currentUser())) return Response.json({ hits: [] }, { status: 401, headers });
  const { ctx } = await seller();
  if (!ctx.ok) return Response.json({ hits: [] }, { status: 403, headers });
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  const found = await sellerSearch(ctx.scope, q);
  // A whole order number names one order: it comes first, also when newer orders match the same digits in a phone number.
  const number = /^#?(\d{1,15})$/.exec(q)?.[1];
  const exact = number && can(ctx.scope, "orders.read") ? (found.orders.find((o) => o.id === Number(number)) ?? (await getOrder(ctx.scope, Number(number)))) : null;
  const orders = exact ? [exact, ...found.orders.filter((o) => o.id !== exact.id)] : found.orders;
  const all = `?${new URLSearchParams({ q })}`;
  const hits: PaletteHit[] = [
    ...orders.map((o) => ({ kind: "order" as const, href: `/seller/orders/${o.id}`, label: `#${o.id} · ${o.buyerName}`, note: `${orderStatusLabel[o.status]} · ${tanggal(o.createdAt)}`, amount: rupiah(o.billIdr) })),
    ...(orders.length ? [{ kind: "order" as const, href: `/seller/orders${all}`, label: "Lihat semua di Pesanan" }] : []),
    ...found.customers.map((c) => ({ kind: "customer" as const, href: `/seller/customers/${c.id}`, label: c.name, note: `${c.phone} · ${angka(c.orders)} pesanan` })),
    ...(found.customers.length ? [{ kind: "customer" as const, href: `/seller/customers${all}`, label: "Lihat semua di Pelanggan" }] : []),
    ...found.products.map((p) => ({ kind: "product" as const, href: `/seller/products/${p.id}`, label: p.title, note: `${productStatusLabel[p.status]} · ID ${p.catalogId}` })),
  ];
  return Response.json({ hits }, { headers });
}
