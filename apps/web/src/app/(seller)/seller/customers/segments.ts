import type { Tone } from "@/lib/status";
import type { CustomerSegment } from "@bukalaris/db";

export const SEGMENT_TONE: Record<CustomerSegment, Tone> = {
  new: "default",
  repeat: "success",
  risky: "destructive",
  dormant: "secondary",
};

/** Strips spaces/punctuation for a clean `tel:` link while keeping leading `+` and digits. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
