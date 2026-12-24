import { notFound } from "next/navigation";

/** An unknown address answers 404 inside the console, with its menu (not-found.tsx beside it). */
export default function UnknownPage() {
  notFound();
}
