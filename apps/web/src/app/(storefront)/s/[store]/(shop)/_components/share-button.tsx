"use client";

import { useState, useSyncExternalStore } from "react";

const never = () => () => {};

/** C11: the phone's own share sheet; where the browser has none, the button copies the address. It needs a script, so without one it is not drawn. */
export function ShareButton({ title, url, className = "" }: { title: string; url: string; className?: string }) {
  const sheet = useSyncExternalStore(never, () => typeof navigator.share === "function", () => true);
  const [said, setSaid] = useState("");
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 [@media(scripting:none)]:hidden ${className}`}>
      <button
        type="button"
        className="inline-flex min-h-11 cursor-pointer items-center rounded-sm font-medium text-foreground underline underline-offset-4"
        onClick={async () => {
          if (sheet) return void navigator.share({ title, url }).catch(() => {}); // closing the sheet is not an error
          setSaid(await navigator.clipboard.writeText(url).then(() => "Tautan tersalin.", () => "Gagal menyalin."));
          setTimeout(() => setSaid(""), 2000);
        }}
      >
        {sheet ? "Bagikan" : "Salin tautan"}
      </button>
      <span aria-live="polite">{said}</span>
    </span>
  );
}
