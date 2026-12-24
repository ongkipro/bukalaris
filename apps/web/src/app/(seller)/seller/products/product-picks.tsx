"use client";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { BulkAction, BulkBar, useListSelection } from "@/components/list-selection";
import { NoticeMessage } from "@/components/notice-message";
import { useCsrfToken } from "@/lib/auth-csrf-form";
import Link from "next/link";
import { undoAction } from "../undo";
import { Button } from "@/components/ui/button";
import { useState, useTransition, type ReactNode } from "react";
import { productStatusesAction, type StatusState } from "./batch-actions";

type Status = "active" | "draft" | "archived";
const DONE: Record<Status, string> = { active: "diaktifkan", draft: "dijadikan draf", archived: "diarsipkan" };

/** Tick products and change their status together, as on the order list (`OrderPicks`). The rows are the page's own; the answer names what was refused. */
export function ProductPicks({ back, children }: { /** The list as it is shown now. */ back: string; children: ReactNode }) {
  const csrf = useCsrfToken();
  const { listProps, picks, every, setAll, keep } = useListSelection();
  const ids = picks.map((p) => p.id);
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<StatusState & { to?: Status }>({});
  const [busy, start] = useTransition();
  const run = (to: Status) => {
    if (busy) return;
    const form = new FormData();
    if (csrf) form.set("_csrf", csrf);
    for (const id of ids) form.append("productId", id);
    form.set("status", to);
    start(async () => {
      const result = await productStatusesAction(back, form);
      setAnswer({ ...result, to });
      if (result.results) keep(result.results.filter((r) => r.refused).map((r) => String(r.id))); // what was refused stays ticked
    });
  };
  const undo = () => {
    if (busy || !answer.undo) return;
    const form = new FormData();
    if (csrf) form.set("_csrf", csrf);
    form.set("undo", answer.undo);
    start(async () => {
      setAnswer({});
      await undoAction(form).catch((err: unknown) => {
        // As in `RowMenu`: the router is on its way already.
        if (!(err instanceof Error && String((err as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT;"))) throw err;
      });
    });
  };
  const refused = answer.results?.filter((r) => r.refused) ?? [];
  const changed = (answer.results?.length ?? 0) - refused.length;
  return (
    <div {...listProps} className="flex min-w-0 flex-col gap-4 [&_tr[data-href]]:scroll-mt-28 [&_tr[data-href]]:scroll-mb-24">
      {answer.error && <NoticeMessage tone="error">{answer.error}</NoticeMessage>}
      {answer.results && answer.to && (
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <NoticeMessage tone={!refused.length ? "success" : changed ? "warning" : "error"}>{changed} dari {answer.results.length} produk {DONE[answer.to]}.</NoticeMessage>
            {answer.undo && <Button variant="ghost" size="sm" onClick={undo}>Urungkan</Button>}
          </div>
          {refused.length > 0 && (
            <ul className="divide-y text-sm" aria-label="Produk yang tidak berubah">
              {refused.map((r) => (
                <li key={r.id} className="grid gap-0.5 py-2.5">
                  <Link href={`/seller/products/${r.id}`} className="w-fit font-medium break-words underline underline-offset-4">{r.title}</Link>
                  <span className="break-words text-muted-foreground">{r.refused}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="min-w-0">{children}</div>
      <BulkBar noun="produk" count={ids.length} every={every} busy={busy} onAll={() => setAll(true)} onClear={() => setAll(false)}>
        <BulkAction aria-disabled={busy || undefined} onClick={() => run("active")}>Aktifkan</BulkAction>
        <BulkAction aria-disabled={busy || undefined} onClick={() => run("draft")}>Jadikan draf</BulkAction>
        <BulkAction aria-disabled={busy || undefined} onClick={() => { if (!busy) setAsking(true); }}>Arsipkan</BulkAction>
      </BulkBar>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Arsipkan ${ids.length} produk?`}
        message="Produk hilang dari toko. Pesanan lama tetap utuh, dan produk bisa ditampilkan lagi kapan saja."
        confirmLabel="Arsipkan"
        onConfirm={() => run("archived")}
      />
    </div>
  );
}
