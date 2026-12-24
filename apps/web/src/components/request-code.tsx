"use client";

import { useRequestId } from "@/lib/use-request-id";

/** The code support asks for, of the request that drew this page. */
export function RequestCode() {
  const id = useRequestId();
  return id && <p className="text-xs text-muted-foreground">Kode permintaan <span className="font-mono break-all" data-testid="request-id">{id}</span></p>;
}
