import { listReturn } from "@/lib/paging";
import type { Tone } from "@/lib/status";
import { CUSTOMER_SEGMENTS, CUSTOMER_SORTS, type CustomerSegment } from "@bukalaris/db";

export const SEGMENT_TONE: Record<CustomerSegment, Tone> = {
  new: "default",
  repeat: "success",
  risky: "destructive",
  dormant: "secondary",
};

/** Strips spaces/punctuation for a clean `tel:` link while keeping leading `+` and digits. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/** The list's filter in its address, read the same way by the list and by a customer opened from it. An unknown part counts as not set. */
export const customerFilterOf = (sp: Record<string, unknown>) => ({
  segment: CUSTOMER_SEGMENTS.find((s) => s === sp.segment),
  sort: CUSTOMER_SORTS.find((s) => s === sp.sort) ?? "recent",
  dir: sp.dir === "asc" ? ("asc" as const) : undefined,
  q: typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "",
});

const LIST = "/seller/customers";
/** The list a customer was opened from (`?back=`), and the address of a customer that keeps it. */
export const customerBack = (back: unknown) => listReturn(back, LIST, ["segment", "q", "sort", "dir", "page"]);
export const customerHref = (id: number, back: string) => `${LIST}/${id}${back === LIST ? "" : `?back=${encodeURIComponent(back)}`}`;
