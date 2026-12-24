"use client";

import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

/**
 * Copies a catalog id or URL; the outcome is announced politely without claiming the page's status role (UX-9). `daily`: copying is the work of the page,
 * so the button is an outlined 44 px target on a phone and says the outcome itself, without moving what stands beside it.
 */
export function CopyButton({ value, label, daily = false }: { value: string; label: string; daily?: boolean }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <span className={cn("inline-flex items-center gap-2", daily && "relative")}>
      <Button
        type="button"
        size={daily ? "sm" : "xs"}
        variant="ghost"
        aria-label={`Salin ${label}`}
        className={cn("text-muted-foreground hover:text-foreground", daily && "min-w-22 max-sm:border-(--button-border) max-sm:text-foreground")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setState("done");
          } catch {
            setState("failed");
          }
          setTimeout(() => setState("idle"), 2000);
        }}
      >
        {state === "done" ? <CheckIcon data-icon="inline-start" aria-hidden /> : <CopyIcon data-icon="inline-start" aria-hidden />}
        {daily && state !== "idle" ? (state === "done" ? "Tersalin" : "Gagal") : "Salin"}
      </Button>
      <span aria-live="polite" className={daily ? "sr-only" : "text-xs text-muted-foreground"}>
        {state === "done" ? "Tersalin." : state === "failed" ? "Gagal menyalin." : ""}
      </span>
    </span>
  );
}
