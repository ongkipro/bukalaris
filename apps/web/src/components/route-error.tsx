"use client";

import { Panel } from "@/components/console-section";
import { RequestCode } from "@/components/request-code";
import { Button } from "@/components/ui/button";

/**
 * In-shell error boundary for the consoles: the navigation stays usable, the operator gets the
 * support reference (request id + digest) and a retry. Never prints internals.
 */
export function RouteError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <Panel role="alert" className="mx-auto max-w-xl">
      <div>
        <h1 className="text-lg font-semibold">Halaman ini sedang tidak bisa ditampilkan</h1>
        <p className="mt-1 text-sm text-muted-foreground">Coba lagi sebentar lagi. Kalau masih gagal, hubungi dukungan dan sebutkan kode di bawah.</p>
      </div>
      <div className="grid gap-1">
        <RequestCode />
        {error.digest && <p className="text-xs text-muted-foreground">Kode kesalahan <span className="font-mono break-all">{error.digest}</span></p>}
      </div>
      <div>
        <Button type="button" onClick={() => retry()}>Coba lagi</Button>
      </div>
    </Panel>
  );
}
