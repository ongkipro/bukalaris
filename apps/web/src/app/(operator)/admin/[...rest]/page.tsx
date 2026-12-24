import { consoleGate } from "@/lib/console-gate";
import { notFound } from "next/navigation";

/** An unknown address answers 404 inside the console, with its menu (not-found.tsx beside it); the gate comes first, as on every page. */
export default async function UnknownPage() {
  await consoleGate("/admin/[...rest]");
  notFound();
}
