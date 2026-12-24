import { cn } from "cn";
import chart from "./mascot/chart.webp";
import empty from "./mascot/empty.webp";
import money from "./mascot/money.webp";
import packing from "./mascot/packing.webp";
import people from "./mascot/people.webp";
import photo from "./mascot/photo.webp";
import search from "./mascot/search.webp";

const POSE = { chart, empty, money, packing, people, photo, search };
export type MascotPose = keyof typeof POSE;

/** The shopping bag of the consoles, generated for this project and decoration only: the words beside it carry the meaning. Only in an empty state, never beside data and never on a seller's storefront. */
export function Mascot({ pose, className }: { pose: MascotPose; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- about 25 KB from our own build; next/image writes a style attribute, which the CSP refuses
  return <img src={POSE[pose].src} alt="" width={640} height={640} decoding="async" draggable={false} className={cn("block object-contain select-none", className)} />;
}
