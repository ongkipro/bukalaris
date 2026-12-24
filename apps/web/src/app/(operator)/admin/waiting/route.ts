import { consoleGate } from "@/lib/console-gate";
import { waitingRows } from "../nav";

/** The counts of the menu, asked once a minute by an open Owner console: numbers only, for the rows this operator may open. */
export async function GET() {
  const g = await consoleGate("/admin/waiting");
  const headers = { "cache-control": "private, no-store" };
  if (!g.ok) return Response.json({ counts: {} }, { status: 403, headers });
  return Response.json({ store: 0, counts: await waitingRows(g.op) }, { headers });
}
