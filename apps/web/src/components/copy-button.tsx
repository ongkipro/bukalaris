"use client";

import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

/**
 * Copies a value using the Clipboard API with a hidden-textarea execCommand fallback when clipboard access is unavailable.
 */
async function copyToClipboard(value: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to execCommand fallback (e.g. non-HTTPS origin or in-app browser).
    }
  }
  if (typeof document === "undefined") return false;
  const area = document.createElement("textarea");
  area.value = value;
  area.readOnly = true;
  area.className = "sr-only";
  document.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange(0, value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(area);
  }
}

/**
 * Copies a catalog id or URL; the outcome is announced politely without claiming the page's status role (UX-9). `daily`: copying is the work of the page,
 * so the button is an outlined 44 px target on a phone and says the outcome itself, without moving what stands beside it.
 */
export function CopyButton({ value, label, daily = false, text = "Salin" }: { value: string; label: string; daily?: boolean; text?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <span className={cn("inline-flex items-center gap-2", daily && "relative")}>
      <Button
        type="button"
        size={daily ? "sm" : "xs"}
        variant={daily ? "outline" : "ghost"}
        aria-label={`Salin ${label}`}
        className={cn(
          daily ? "min-w-22 text-foreground max-sm:h-11" : "text-muted-foreground hover:text-foreground",
        )}
        onClick={async () => {
          const ok = await copyToClipboard(value);
          setState(ok ? "done" : "failed");
          setTimeout(() => setState("idle"), 2000);
        }}
      >
        {state === "done" ? <CheckIcon data-icon="inline-start" aria-hidden className={cn(daily && "text-success")} /> : <CopyIcon data-icon="inline-start" aria-hidden />}
        {daily && state !== "idle" ? (state === "done" ? "Tersalin" : "Gagal") : text}
      </Button>
      <span aria-live="polite" className={daily ? "sr-only" : "text-xs text-muted-foreground"}>
        {state === "done" ? "Tersalin." : state === "failed" ? "Gagal menyalin." : ""}
      </span>
    </span>
  );
}
