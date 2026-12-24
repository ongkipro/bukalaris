"use client";

import { Button } from "@/components/ui/button";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

/** Copies a catalog id or URL; the outcome is announced politely without claiming the page's status role (UX-9). */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="xs"
        variant="ghost"
        aria-label={`Salin ${label}`}
        className="text-muted-foreground hover:text-foreground"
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
        Salin
      </Button>
      <span aria-live="polite" className="text-xs text-muted-foreground">
        {state === "done" ? "Tersalin." : state === "failed" ? "Gagal menyalin." : ""}
      </span>
    </span>
  );
}
