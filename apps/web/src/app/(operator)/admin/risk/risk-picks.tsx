"use client";

import { KeepForm } from "@/components/keep-form";
import { BulkAction, BulkBar, useListSelection } from "@/components/list-selection";
import { PanelBody, PanelFooter, panelFormClass } from "@/components/panel-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { CheckIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { acknowledgeRisksAction } from "./actions";

/** One time and one reason for every flag ("store:rule") in it. `from`: the list to return to. */
export function AckForm({ flags, from }: { flags: readonly string[]; from: string }) {
  return (
    <KeepForm action={acknowledgeRisksAction.bind(null, from)} className={`${panelFormClass} [&>[role=alert]]:mx-5 [&>[role=alert]]:mt-5`} aria-label="Akui tanda risiko">
      {flags.map((flag) => <input key={flag} type="hidden" name="flag" value={flag} />)}
      <PanelBody>
        <fieldset className="grid gap-2">
          <legend className="mb-2 font-medium">Sembunyikan selama</legend>
          <div className="flex gap-5">
            {[1, 7, 30].map((d) => <label key={d} className="inline-flex min-h-9 items-center gap-2 max-sm:min-h-11"><input type="radio" name="days" value={d} defaultChecked={d === 7} className="size-4 accent-primary" />{d} hari</label>)}
          </div>
        </fieldset>
        <div className="grid gap-2">
          <Label htmlFor="risk-reason">Alasan</Label>
          <Input id="risk-reason" name="reason" required minLength={5} maxLength={500} />
        </div>
      </PanelBody>
      <PanelFooter><SubmitButton>Akui</SubmitButton></PanelFooter>
    </KeepForm>
  );
}

/** The flags of the page (`children`, drawn by the server) with one acknowledgement for the ticked ones (U26). */
export function RiskPicks({ max, from, children }: { max: number; from: string; children: ReactNode }) {
  const { listProps, picks, every, setAll } = useListSelection();
  const [panel, setPanel] = useState<{ open: boolean; flags: string[] }>({ open: false, flags: [] });
  // What was acknowledged leaves the list, and with it its tick: the work is done.
  if (panel.open && picks.length === 0) setPanel((p) => ({ ...p, open: false }));
  return (
    <div {...listProps}>
      {children}
      <BulkBar noun="tanda" count={picks.length} max={max} every={every} onAll={() => setAll(true)} onClear={() => setAll(false)}>
        <BulkAction disabled={picks.length > max} onClick={() => setPanel({ open: true, flags: picks.map((p) => p.id) })}><CheckIcon data-icon="inline-start" aria-hidden /> Akui</BulkAction>
      </BulkBar>
      <Sheet open={panel.open} onOpenChange={(open) => setPanel((p) => ({ ...p, open }))}>
        <SheetContent showCloseButton={false} className="gap-0">
          <header className="flex items-start gap-3 border-b px-5 py-4">
            <div className="grid flex-1 gap-1">
              <SheetTitle className="text-lg font-semibold">Akui {panel.flags.length} tanda</SheetTitle>
              <SheetDescription>Tanda kembali kalau belum beres saat waktunya habis.</SheetDescription>
            </div>
            <SheetClose render={<Button variant="ghost" size="icon" className="-mr-2 shrink-0 max-sm:size-11" />}><XIcon aria-hidden /><span className="sr-only">Tutup</span></SheetClose>
          </header>
          <AckForm flags={panel.flags} from={from} />
        </SheetContent>
      </Sheet>
    </div>
  );
}
